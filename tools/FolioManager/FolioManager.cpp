#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0601

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <winhttp.h>
#include <bcrypt.h>

#include <algorithm>
#include <array>
#include <cstdint>
#include <cwchar>
#include <cstring>
#include <functional>
#include <cstdlib>
#include <cwctype>
#include <iomanip>
#include <iterator>
#include <sstream>
#include <string>
#include <vector>

#include "resource.h"
#include "compose-status.h"

#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "uuid.lib")
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "bcrypt.lib")
#pragma comment(lib, "advapi32.lib")

namespace {
constexpr wchar_t kMutexName[] = L"Local\\FolioManagerTray";
constexpr UINT kTrayMessage = WM_APP + 41;
constexpr UINT_PTR kStatusTimer = 1;
constexpr UINT kStatusId = 100;
constexpr UINT kOpenId = 101;
constexpr UINT kStartId = 102;
constexpr UINT kStopId = 103;
constexpr UINT kRestartId = 104;
constexpr UINT kUpdateId = 105;
constexpr UINT kLogsId = 106;
constexpr UINT kFolderId = 107;
constexpr UINT kAutoStartId = 108;
constexpr UINT kWindowsStartId = 109;
constexpr UINT kExitId = 110;
constexpr UINT kDockerModeId = 111;
constexpr UINT kBackupId = 112;
constexpr DWORD kStartupTimeoutMs = 240000;
constexpr DWORD kStopTimeoutMs = 15000;

struct Settings {
    std::wstring projectRoot;
    std::wstring managerToken;
    bool startWithWindows = true;
    bool autoStartFolio = true;
    bool useDockerCompose = false;
};

struct Status {
    bool running = false;
    bool managed = false;
    DWORD pid = 0;
    bool available = true;
    bool healthy = false;
    std::wstring detail;
};

struct Result {
    bool success = false;
    std::wstring message;
};

struct CommandResult {
    bool success = false;
    DWORD exitCode = 1;
    std::wstring output;
};

HINSTANCE g_instance = nullptr;
HWND g_window = nullptr;
HANDLE g_mutex = nullptr;
HANDLE g_launcher = nullptr;
DWORD g_launcherPid = 0;
NOTIFYICONDATAW g_tray = {};
HICON g_icon = nullptr;
Settings g_settings;
std::wstring g_localAppData;
std::wstring g_installDir;
std::wstring g_installedExe;
std::wstring g_settingsPath;
std::wstring g_legacySettingsPath;
std::wstring g_logPath;
int g_port = 5057;
bool g_busy = false;
bool g_exiting = false;
bool g_trayAdded = false;
bool g_modeSettingExists = false;
UINT g_taskbarCreatedMessage = 0;

std::wstring Join(const std::wstring& left, const std::wstring& right) {
    if (left.empty()) return right;
    if (left.back() == L'\\' || left.back() == L'/') return left + right;
    return left + L"\\" + right;
}

std::wstring Trim(std::wstring value) {
    const auto first = value.find_first_not_of(L" \t\r\n");
    if (first == std::wstring::npos) return L"";
    const auto last = value.find_last_not_of(L" \t\r\n");
    return value.substr(first, last - first + 1);
}

std::wstring Lower(std::wstring value) {
    std::transform(value.begin(), value.end(), value.begin(),
        [](wchar_t c) { return static_cast<wchar_t>(std::towlower(c)); });
    return value;
}

bool StartsWithI(const std::wstring& value, const std::wstring& prefix) {
    return value.size() >= prefix.size() && _wcsnicmp(value.c_str(), prefix.c_str(), prefix.size()) == 0;
}

std::wstring Utf8ToWide(const std::string& value) {
    if (value.empty()) return L"";
    int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(),
        static_cast<int>(value.size()), nullptr, 0);
    UINT page = CP_UTF8;
    DWORD flags = MB_ERR_INVALID_CHARS;
    if (size == 0) {
        page = CP_ACP;
        flags = 0;
        size = MultiByteToWideChar(page, flags, value.data(), static_cast<int>(value.size()), nullptr, 0);
    }
    if (size <= 0) return L"";
    std::wstring result(static_cast<size_t>(size), L'\0');
    MultiByteToWideChar(page, flags, value.data(), static_cast<int>(value.size()), result.data(), size);
    return result;
}

std::string WideToUtf8(const std::wstring& value) {
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, 0, value.data(),
        static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) return {};
    std::string result(static_cast<size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()),
        result.data(), size, nullptr, nullptr);
    return result;
}

bool FileExists(const std::wstring& path) {
    const DWORD attributes = GetFileAttributesW(path.c_str());
    return attributes != INVALID_FILE_ATTRIBUTES && !(attributes & FILE_ATTRIBUTE_DIRECTORY);
}

bool DirectoryExists(const std::wstring& path) {
    const DWORD attributes = GetFileAttributesW(path.c_str());
    return attributes != INVALID_FILE_ATTRIBUTES && (attributes & FILE_ATTRIBUTE_DIRECTORY);
}

bool EnsureDirectory(const std::wstring& path) {
    if (DirectoryExists(path)) return true;
    if (CreateDirectoryW(path.c_str(), nullptr)) return true;
    return GetLastError() == ERROR_ALREADY_EXISTS && DirectoryExists(path);
}

std::wstring GetExecutablePath() {
    std::vector<wchar_t> buffer(32768);
    const DWORD length = GetModuleFileNameW(nullptr, buffer.data(), static_cast<DWORD>(buffer.size()));
    if (length == 0 || length >= buffer.size()) return L"";
    return std::wstring(buffer.data(), length);
}

std::wstring FullPath(const std::wstring& path) {
    std::vector<wchar_t> buffer(32768);
    const DWORD length = GetFullPathNameW(path.c_str(), static_cast<DWORD>(buffer.size()), buffer.data(), nullptr);
    if (length == 0 || length >= buffer.size()) return path;
    std::wstring result(buffer.data(), length);
    while (result.size() > 3 && (result.back() == L'\\' || result.back() == L'/')) result.pop_back();
    return result;
}

bool SamePath(const std::wstring& first, const std::wstring& second) {
    return _wcsicmp(FullPath(first).c_str(), FullPath(second).c_str()) == 0;
}

bool FilesIdentical(const std::wstring& firstPath, const std::wstring& secondPath) {
    HANDLE first = CreateFileW(firstPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (first == INVALID_HANDLE_VALUE) return false;
    HANDLE second = CreateFileW(secondPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (second == INVALID_HANDLE_VALUE) {
        CloseHandle(first);
        return false;
    }

    LARGE_INTEGER firstSize = {}, secondSize = {};
    bool same = GetFileSizeEx(first, &firstSize) && GetFileSizeEx(second, &secondSize)
        && firstSize.QuadPart == secondSize.QuadPart;
    std::array<char, 64 * 1024> a = {}, b = {};
    while (same) {
        DWORD readA = 0, readB = 0;
        if (!ReadFile(first, a.data(), static_cast<DWORD>(a.size()), &readA, nullptr)
            || !ReadFile(second, b.data(), static_cast<DWORD>(b.size()), &readB, nullptr)) {
            same = false;
            break;
        }
        if (readA != readB || (readA > 0 && memcmp(a.data(), b.data(), readA) != 0)) {
            same = false;
            break;
        }
        if (readA == 0) break;
    }
    CloseHandle(first);
    CloseHandle(second);
    return same;
}

std::wstring JsonEscape(const std::wstring& value) {
    std::wstring out;
    for (wchar_t c : value) {
        switch (c) {
        case L'\\': out += L"\\\\"; break;
        case L'"': out += L"\\\""; break;
        case L'\b': out += L"\\b"; break;
        case L'\f': out += L"\\f"; break;
        case L'\n': out += L"\\n"; break;
        case L'\r': out += L"\\r"; break;
        case L'\t': out += L"\\t"; break;
        default:
            if (c < 0x20) {
                wchar_t escaped[7] = {};
                swprintf_s(escaped, L"\\u%04x", static_cast<unsigned int>(c));
                out += escaped;
            } else out += c;
        }
    }
    return out;
}

bool ReadTextUtf8(const std::wstring& path, std::wstring& value) {
    HANDLE file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
        nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER length = {};
    if (!GetFileSizeEx(file, &length) || length.QuadPart < 0 || length.QuadPart > 16 * 1024 * 1024) {
        CloseHandle(file);
        return false;
    }
    std::string bytes(static_cast<size_t>(length.QuadPart), '\0');
    size_t offset = 0;
    while (offset < bytes.size()) {
        DWORD read = 0;
        const DWORD requested = static_cast<DWORD>(std::min<size_t>(bytes.size() - offset, 1024 * 1024));
        if (!ReadFile(file, bytes.data() + offset, requested, &read, nullptr) || read == 0) {
            CloseHandle(file);
            return false;
        }
        offset += read;
    }
    CloseHandle(file);
    if (bytes.size() >= 3 && static_cast<unsigned char>(bytes[0]) == 0xEF
        && static_cast<unsigned char>(bytes[1]) == 0xBB && static_cast<unsigned char>(bytes[2]) == 0xBF)
        bytes.erase(0, 3);
    value = Utf8ToWide(bytes);
    return true;
}

bool WriteTextUtf8(const std::wstring& path, const std::wstring& value) {
    const std::string bytes = WideToUtf8(value);
    HANDLE file = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
        CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    size_t offset = 0;
    bool ok = true;
    while (offset < bytes.size()) {
        DWORD written = 0;
        const DWORD requested = static_cast<DWORD>(std::min<size_t>(bytes.size() - offset, 1024 * 1024));
        if (!WriteFile(file, bytes.data() + offset, requested, &written, nullptr) || written == 0) {
            ok = false;
            break;
        }
        offset += written;
    }
    CloseHandle(file);
    return ok;
}

void Log(const std::wstring& message) {
    if (g_logPath.empty()) return;
    EnsureDirectory(Join(g_installDir, L"logs"));
    WIN32_FILE_ATTRIBUTE_DATA attributes = {};
    if (GetFileAttributesExW(g_logPath.c_str(), GetFileExInfoStandard, &attributes)) {
        const ULONGLONG size = (static_cast<ULONGLONG>(attributes.nFileSizeHigh) << 32) | attributes.nFileSizeLow;
        if (size > 2ULL * 1024 * 1024) {
            const std::wstring previous = g_logPath + L".1";
            DeleteFileW(previous.c_str());
            MoveFileExW(g_logPath.c_str(), previous.c_str(), MOVEFILE_REPLACE_EXISTING);
        }
    }

    SYSTEMTIME now = {};
    GetLocalTime(&now);
    wchar_t prefix[80] = {};
    swprintf_s(prefix, L"[%04u-%02u-%02u %02u:%02u:%02u] ",
        now.wYear, now.wMonth, now.wDay, now.wHour, now.wMinute, now.wSecond);
    const std::string line = WideToUtf8(std::wstring(prefix) + message + L"\r\n");
    HANDLE file = CreateFileW(g_logPath.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE,
        nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return;
    DWORD written = 0;
    WriteFile(file, line.data(), static_cast<DWORD>(line.size()), &written, nullptr);
    CloseHandle(file);
}

std::wstring JsonStringProperty(const std::wstring& json, const std::wstring& key) {
    const std::wstring marker = L"\"" + key + L"\"";
    size_t position = json.find(marker);
    if (position == std::wstring::npos) return L"";
    position = json.find(L':', position + marker.size());
    if (position == std::wstring::npos) return L"";
    position = json.find_first_not_of(L" \t\r\n", position + 1);
    if (position == std::wstring::npos || json[position] != L'"') return L"";
    ++position;

    std::wstring result;
    while (position < json.size()) {
        wchar_t c = json[position++];
        if (c == L'"') return result;
        if (c != L'\\') {
            result += c;
            continue;
        }
        if (position >= json.size()) return L"";
        const wchar_t escaped = json[position++];
        switch (escaped) {
        case L'"': result += L'"'; break;
        case L'\\': result += L'\\'; break;
        case L'/': result += L'/'; break;
        case L'b': result += L'\b'; break;
        case L'f': result += L'\f'; break;
        case L'n': result += L'\n'; break;
        case L'r': result += L'\r'; break;
        case L't': result += L'\t'; break;
        case L'u': {
            if (position + 4 > json.size()) return L"";
            wchar_t code = 0;
            for (int i = 0; i < 4; ++i) {
                const wchar_t h = json[position++];
                code = static_cast<wchar_t>(code * 16 + (h >= L'0' && h <= L'9' ? h - L'0'
                    : h >= L'a' && h <= L'f' ? h - L'a' + 10
                    : h >= L'A' && h <= L'F' ? h - L'A' + 10 : 0));
            }
            result += code;
            break;
        }
        default: return L"";
        }
    }
    return L"";
}

bool JsonBoolProperty(const std::wstring& json, const std::wstring& key, bool fallback) {
    const std::wstring marker = L"\"" + key + L"\"";
    size_t position = json.find(marker);
    if (position == std::wstring::npos) return fallback;
    position = json.find(L':', position + marker.size());
    if (position == std::wstring::npos) return fallback;
    position = json.find_first_not_of(L" \t\r\n", position + 1);
    if (position == std::wstring::npos) return fallback;
    if (json.compare(position, 4, L"true") == 0) return true;
    if (json.compare(position, 5, L"false") == 0) return false;
    return fallback;
}

std::wstring NewManagerToken() {
    std::array<unsigned char, 32> bytes = {};
    if (BCryptGenRandom(nullptr, bytes.data(), static_cast<ULONG>(bytes.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0)
        return L"";
    static constexpr wchar_t hex[] = L"0123456789abcdef";
    std::wstring token;
    token.reserve(64);
    for (unsigned char byte : bytes) {
        token += hex[byte >> 4];
        token += hex[byte & 0x0F];
    }
    return token;
}

bool HasDockerConfiguration(const std::wstring& root) {
    return !root.empty() && FileExists(Join(root, L"compose.yaml"))
        && FileExists(Join(root, L"docker.env"));
}

bool SaveSettings() {
    std::wostringstream json;
    json << L"{\n"
         << L"  \"ProjectRoot\": \"" << JsonEscape(g_settings.projectRoot) << L"\",\n"
         << L"  \"ManagerToken\": \"" << JsonEscape(g_settings.managerToken) << L"\",\n"
         << L"  \"StartWithWindows\": " << (g_settings.startWithWindows ? L"true" : L"false") << L",\n"
         << L"  \"UseDockerCompose\": " << (g_settings.useDockerCompose ? L"true" : L"false") << L",\n"
         << L"  \"AutoStartFolio\": " << (g_settings.autoStartFolio ? L"true" : L"false") << L"\n"
         << L"}\n";
    const std::wstring temporary = g_settingsPath + L".tmp";
    if (!WriteTextUtf8(temporary, json.str())) return false;
    if (!MoveFileExW(temporary.c_str(), g_settingsPath.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileW(temporary.c_str());
        return false;
    }
    return true;
}

bool LoadSettings() {
    std::wstring json;
    if (!ReadTextUtf8(g_settingsPath, json))
        ReadTextUtf8(g_legacySettingsPath, json);

    g_modeSettingExists = json.find(L"\"UseDockerCompose\"") != std::wstring::npos;
    if (!json.empty()) {
        g_settings.projectRoot = JsonStringProperty(json, L"ProjectRoot");
        g_settings.managerToken = JsonStringProperty(json, L"ManagerToken");
        g_settings.startWithWindows = JsonBoolProperty(json, L"StartWithWindows", true);
        g_settings.autoStartFolio = JsonBoolProperty(json, L"AutoStartFolio", true);
        g_settings.useDockerCompose = JsonBoolProperty(json, L"UseDockerCompose", false);
    }
    if (!g_modeSettingExists)
        g_settings.useDockerCompose = HasDockerConfiguration(g_settings.projectRoot);
    if (g_settings.managerToken.size() != 64)
        g_settings.managerToken = NewManagerToken();
    if (g_settings.managerToken.empty()) {
        Log(L"Could not generate the private manager token.");
        return false;
    }
    if (!SaveSettings()) {
        Log(L"Could not write settings.json.");
        return false;
    }
    return true;
}

std::wstring ProjectFolderProblem(const std::wstring& path) {
    if (path.empty()) return L"No project folder is configured.";
    if (!DirectoryExists(path)) return L"The folder does not exist or cannot be accessed.";
    if (!FileExists(Join(path, L"Start.bat"))) return L"Start.bat is missing.";
    if (!FileExists(Join(path, L"server.ts"))) return L"server.ts is missing.";
    if (!FileExists(Join(path, L"package.json"))) return L"package.json is missing.";
    if (GetFileAttributesW(Join(path, L".git").c_str()) == INVALID_FILE_ATTRIBUTES)
        return L"The .git directory or worktree file is missing.";
    return L"";
}

bool IsProjectFolder(const std::wstring& path) {
    return ProjectFolderProblem(path).empty();
}

std::wstring BrowseForFolder(const std::wstring& initialPath) {
    IFileDialog* dialog = nullptr;
    HRESULT hr = CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(&dialog));
    if (FAILED(hr) || !dialog) return L"";

    DWORD options = 0;
    dialog->GetOptions(&options);
    dialog->SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
    dialog->SetTitle(L"Select the Local Design Library Git checkout");
    dialog->SetOkButtonLabel(L"Select project folder");

    if (!initialPath.empty() && DirectoryExists(initialPath)) {
        IShellItem* initial = nullptr;
        if (SUCCEEDED(SHCreateItemFromParsingName(initialPath.c_str(), nullptr, IID_PPV_ARGS(&initial)))) {
            dialog->SetFolder(initial);
            initial->Release();
        }
    }

    std::wstring selected;
    if (SUCCEEDED(dialog->Show(g_window))) {
        IShellItem* item = nullptr;
        if (SUCCEEDED(dialog->GetResult(&item)) && item) {
            PWSTR path = nullptr;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &path)) && path) {
                selected = path;
                CoTaskMemFree(path);
            }
            item->Release();
        }
    }
    dialog->Release();
    return selected;
}

bool RegisterWindowsStartup(bool enabled) {
    HKEY key = nullptr;
    const LONG opened = RegCreateKeyExW(HKEY_CURRENT_USER,
        L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, nullptr, 0,
        KEY_SET_VALUE, nullptr, &key, nullptr);
    if (opened != ERROR_SUCCESS) return false;

    LONG result = ERROR_SUCCESS;
    if (enabled) {
        const std::wstring value = L"\"" + g_installedExe + L"\"";
        result = RegSetValueExW(key, L"FolioManager", 0, REG_SZ,
            reinterpret_cast<const BYTE*>(value.c_str()),
            static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    } else {
        result = RegDeleteValueW(key, L"FolioManager");
        if (result == ERROR_FILE_NOT_FOUND) result = ERROR_SUCCESS;
    }
    RegCloseKey(key);
    return result == ERROR_SUCCESS;
}

bool EnsureInstalled() {
    const std::wstring current = GetExecutablePath();
    if (current.empty()) return false;
    if (SamePath(current, g_installedExe)) return true;

    EnsureDirectory(g_installDir);
    const std::wstring staged = g_installedExe + L".new";
    DeleteFileW(staged.c_str());

    if (!FileExists(g_installedExe) || !FilesIdentical(current, g_installedExe)) {
        if (!CopyFileW(current.c_str(), staged.c_str(), FALSE)) {
            MessageBoxW(nullptr, L"Windows could not stage the new Folio Manager executable.",
                L"Folio Manager", MB_ICONERROR | MB_OK);
            return false;
        }
        if (!MoveFileExW(staged.c_str(), g_installedExe.c_str(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
            DeleteFileW(staged.c_str());
            MessageBoxW(nullptr, L"Windows could not replace the installed Folio Manager. Close the existing tray manager and try again.",
                L"Folio Manager", MB_ICONERROR | MB_OK);
            return false;
        }
        Log(L"Installed or upgraded Folio Manager at " + g_installedExe);
        if (!FilesIdentical(current, g_installedExe)) {
            MessageBoxW(nullptr, L"The installed executable did not match the downloaded file after copying.",
                L"Folio Manager", MB_ICONERROR | MB_OK);
            return false;
        }
    } else {
        Log(L"The installed Folio Manager is already current: " + g_installedExe);
    }

    HINSTANCE launched = ShellExecuteW(nullptr, L"open", g_installedExe.c_str(), nullptr,
        g_installDir.c_str(), SW_SHOWNORMAL);
    if (reinterpret_cast<INT_PTR>(launched) <= 32) {
        MessageBoxW(nullptr, L"Windows could not launch the installed Folio Manager.",
            L"Folio Manager", MB_ICONERROR | MB_OK);
    }
    return false;
}

std::wstring QuoteArgument(const std::wstring& argument) {
    if (argument.find_first_of(L" \t\n\v\"") == std::wstring::npos)
        return argument;
    std::wstring result = L"\"";
    size_t slashes = 0;
    for (wchar_t c : argument) {
        if (c == L'\\') {
            ++slashes;
        } else if (c == L'"') {
            result.append(slashes * 2 + 1, L'\\');
            result += L'"';
            slashes = 0;
        } else {
            result.append(slashes, L'\\');
            slashes = 0;
            result += c;
        }
    }
    result.append(slashes * 2, L'\\');
    result += L'"';
    return result;
}

std::vector<wchar_t> BuildEnvironment(const std::vector<std::wstring>& overrides) {
    std::vector<std::wstring> entries;
    LPWCH environment = GetEnvironmentStringsW();
    if (environment) {
        for (const wchar_t* item = environment; *item; item += wcslen(item) + 1) {
            std::wstring entry(item);
            bool replace = false;
            for (const auto& overrideValue : overrides) {
                const size_t equals = overrideValue.find(L'=');
                if (equals != std::wstring::npos && StartsWithI(entry, overrideValue.substr(0, equals) + L"=")) {
                    replace = true;
                    break;
                }
            }
            if (!replace) entries.push_back(std::move(entry));
        }
        FreeEnvironmentStringsW(environment);
    }
    for (const auto& value : overrides) entries.push_back(value);
    std::sort(entries.begin(), entries.end(), [](const std::wstring& a, const std::wstring& b) {
        return _wcsicmp(a.c_str(), b.c_str()) < 0;
    });

    size_t total = 1;
    for (const auto& entry : entries) total += entry.size() + 1;
    std::vector<wchar_t> block;
    block.reserve(total);
    for (const auto& entry : entries) {
        block.insert(block.end(), entry.begin(), entry.end());
        block.push_back(L'\0');
    }
    block.push_back(L'\0');
    return block;
}

std::wstring Tail(const std::wstring& value, size_t maximum) {
    if (value.size() <= maximum) return value;
    return L"...(earlier output omitted)...\r\n" + value.substr(value.size() - maximum);
}

CommandResult RunCommand(const std::wstring& executable, const std::wstring& commandLine,
    const std::wstring& workingDirectory, DWORD timeoutMs,
    const std::vector<std::wstring>& environment = {}, bool writeLog = true) {
    SECURITY_ATTRIBUTES security = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE readPipe = nullptr, writePipe = nullptr;
    if (!CreatePipe(&readPipe, &writePipe, &security, 0)) {
        return { false, 1, L"Could not create a command output pipe." };
    }
    SetHandleInformation(readPipe, HANDLE_FLAG_INHERIT, 0);

    STARTUPINFOW startup = {};
    startup.cb = sizeof(startup);
    startup.dwFlags = STARTF_USESHOWWINDOW | STARTF_USESTDHANDLES;
    startup.wShowWindow = SW_HIDE;
    startup.hStdOutput = writePipe;
    startup.hStdError = writePipe;
    startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);

    PROCESS_INFORMATION process = {};
    std::vector<wchar_t> mutableCommand(commandLine.begin(), commandLine.end());
    mutableCommand.push_back(L'\0');
    std::vector<wchar_t> envBlock;
    LPVOID environmentBlock = nullptr;
    if (!environment.empty()) {
        envBlock = BuildEnvironment(environment);
        environmentBlock = envBlock.data();
    }

    const BOOL created = CreateProcessW(executable.c_str(), mutableCommand.data(), nullptr, nullptr,
        TRUE, CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT, environmentBlock,
        workingDirectory.empty() ? nullptr : workingDirectory.c_str(), &startup, &process);
    CloseHandle(writePipe);

    if (!created) {
        const DWORD error = GetLastError();
        CloseHandle(readPipe);
        wchar_t message[128] = {};
        swprintf_s(message, L"CreateProcess failed with Windows error %lu.", error);
        return { false, error, message };
    }

    std::string output;
    const ULONGLONG started = GetTickCount64();
    bool timedOut = false;
    for (;;) {
        DWORD available = 0;
        if (PeekNamedPipe(readPipe, nullptr, 0, nullptr, &available, nullptr) && available > 0) {
            std::array<char, 8192> buffer = {};
            DWORD read = 0;
            if (ReadFile(readPipe, buffer.data(),
                static_cast<DWORD>(std::min<size_t>(buffer.size(), available)), &read, nullptr) && read > 0) {
                output.append(buffer.data(), read);
                if (output.size() > 2 * 1024 * 1024)
                    output.erase(0, output.size() - 2 * 1024 * 1024);
            }
        }

        const DWORD wait = WaitForSingleObject(process.hProcess, 50);
        if (wait == WAIT_OBJECT_0) break;
        if (wait == WAIT_FAILED) break;
        if (GetTickCount64() - started > timeoutMs) {
            timedOut = true;
            TerminateProcess(process.hProcess, ERROR_TIMEOUT);
            WaitForSingleObject(process.hProcess, 5000);
            break;
        }
    }

    for (;;) {
        DWORD available = 0;
        if (!PeekNamedPipe(readPipe, nullptr, 0, nullptr, &available, nullptr) || available == 0) break;
        std::array<char, 8192> buffer = {};
        DWORD read = 0;
        if (!ReadFile(readPipe, buffer.data(),
            static_cast<DWORD>(std::min<size_t>(buffer.size(), available)), &read, nullptr) || read == 0) break;
        output.append(buffer.data(), read);
    }

    DWORD exitCode = 1;
    GetExitCodeProcess(process.hProcess, &exitCode);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    CloseHandle(readPipe);

    std::wstring wideOutput = Utf8ToWide(output);
    if (timedOut) wideOutput += L"\r\nCommand timed out.";
    if (writeLog) {
        Log(L"Command: " + commandLine + L"\r\nExit: " + std::to_wstring(exitCode)
            + L"\r\n" + Tail(wideOutput, 12000));
    }
    return { !timedOut && exitCode == 0, exitCode, wideOutput };
}

std::wstring FindDockerExecutable() {
    std::vector<wchar_t> buffer(32768);
    const DWORD length = SearchPathW(nullptr, L"docker.exe", nullptr,
        static_cast<DWORD>(buffer.size()), buffer.data(), nullptr);
    if (length > 0 && length < buffer.size()) return std::wstring(buffer.data(), length);

    wchar_t* programFiles = nullptr;
    size_t size = 0;
    if (SUCCEEDED(_wdupenv_s(&programFiles, &size, L"ProgramFiles")) && programFiles) {
        const std::wstring candidate = Join(
            Join(std::wstring(programFiles), L"Docker\\Docker\\resources\\bin"), L"docker.exe");
        free(programFiles);
        if (FileExists(candidate)) return candidate;
    }
    return L"";
}

CommandResult RunDockerCompose(const std::vector<std::wstring>& arguments,
    DWORD timeoutMs = 120000, bool writeLog = true) {
    if (!HasDockerConfiguration(g_settings.projectRoot))
        return { false, 2, L"compose.yaml or docker.env is missing from the selected project folder." };

    const std::wstring executable = FindDockerExecutable();
    if (executable.empty())
        return { false, 127, L"Docker CLI was not found. Start or install Docker Desktop and ensure docker.exe is on PATH." };

    std::wstring commandLine = QuoteArgument(executable) + L" compose --env-file "
        + QuoteArgument(Join(g_settings.projectRoot, L"docker.env"));
    for (const auto& argument : arguments)
        commandLine += L" " + QuoteArgument(argument);

    return RunCommand(executable, commandLine, g_settings.projectRoot, timeoutMs, {}, writeLog);
}

std::wstring FindGitExecutable() {
    std::vector<wchar_t> buffer(32768);
    DWORD length = SearchPathW(nullptr, L"git.exe", nullptr, static_cast<DWORD>(buffer.size()), buffer.data(), nullptr);
    if (length > 0 && length < buffer.size()) return std::wstring(buffer.data(), length);

    wchar_t* programFiles = nullptr;
    size_t size = 0;
    std::vector<std::wstring> candidates;
    if (SUCCEEDED(_wdupenv_s(&programFiles, &size, L"ProgramFiles")) && programFiles) {
        const std::wstring root(programFiles);
        candidates.push_back(Join(root, L"Git\\cmd\\git.exe"));
        candidates.push_back(Join(root, L"Git\\bin\\git.exe"));
        free(programFiles);
    }
    wchar_t* programFilesX86 = nullptr;
    size = 0;
    if (SUCCEEDED(_wdupenv_s(&programFilesX86, &size, L"ProgramFiles(x86)")) && programFilesX86) {
        candidates.push_back(Join(std::wstring(programFilesX86), L"Git\\cmd\\git.exe"));
        free(programFilesX86);
    }
    for (const auto& candidate : candidates)
        if (FileExists(candidate)) return candidate;

    // GitHub Desktop bundles its own Git executable. Use it when Git is not
    // on PATH or in the normal Program Files installation.
    std::vector<std::wstring> desktopVersions;
    WIN32_FIND_DATAW findData = {};
    const std::wstring desktopPattern = Join(Join(g_localAppData, L"GitHubDesktop"), L"app-*");
    HANDLE search = FindFirstFileW(desktopPattern.c_str(), &findData);
    if (search != INVALID_HANDLE_VALUE) {
        do {
            if ((findData.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)
                && wcscmp(findData.cFileName, L".") != 0
                && wcscmp(findData.cFileName, L"..") != 0)
                desktopVersions.push_back(Join(Join(g_localAppData, L"GitHubDesktop"), findData.cFileName));
        } while (FindNextFileW(search, &findData));
        FindClose(search);
    }
    std::sort(desktopVersions.begin(), desktopVersions.end(), std::greater<std::wstring>());
    for (const auto& version : desktopVersions) {
        const std::wstring bundledCmd = Join(version, L"resources\\app\\git\\cmd\\git.exe");
        const std::wstring bundledMingw = Join(version, L"resources\\app\\git\\mingw64\\bin\\git.exe");
        if (FileExists(bundledCmd)) return bundledCmd;
        if (FileExists(bundledMingw)) return bundledMingw;
    }
    return L"git.exe";
}

CommandResult RunGit(const std::vector<std::wstring>& arguments, DWORD timeoutMs = 120000,
    bool allowCredentialPrompt = false) {
    const std::wstring executable = FindGitExecutable();
    std::wstring commandLine = QuoteArgument(executable);
    for (const auto& argument : arguments)
        commandLine += L" " + QuoteArgument(argument);

    // Keep local/background Git checks non-interactive, but allow Git Credential
    // Manager to use its GUI/browser sign-in flow for authenticated remote calls.
    const std::vector<std::wstring> environment = allowCredentialPrompt
        ? std::vector<std::wstring>{ L"GIT_TERMINAL_PROMPT=0", L"GCM_INTERACTIVE=auto" }
        : std::vector<std::wstring>{ L"GIT_TERMINAL_PROMPT=0", L"GCM_INTERACTIVE=never" };
    return RunCommand(executable, commandLine, g_settings.projectRoot, timeoutMs, environment);
}

CommandResult RunNpm(const std::wstring& arguments, DWORD timeoutMs) {
    wchar_t comspec[32768] = {};
    DWORD length = GetEnvironmentVariableW(L"ComSpec", comspec, static_cast<DWORD>(std::size(comspec)));
    const std::wstring shell = length > 0 && length < std::size(comspec) ? comspec : L"cmd.exe";
    const std::wstring commandLine = QuoteArgument(shell) + L" /d /s /c \"npm.cmd " + arguments + L"\"";
    return RunCommand(shell, commandLine, g_settings.projectRoot, timeoutMs);
}

bool HttpRequest(const wchar_t* method, const wchar_t* path, DWORD& statusCode,
    std::wstring& response, DWORD timeoutMs = 1800) {
    statusCode = 0;
    response.clear();
    HINTERNET session = WinHttpOpen(L"Folio Manager/1.1", WINHTTP_ACCESS_TYPE_NO_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session) return false;
    WinHttpSetTimeouts(session, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

    HINTERNET connection = WinHttpConnect(session, L"127.0.0.1",
        static_cast<INTERNET_PORT>(g_port), 0);
    if (!connection) {
        WinHttpCloseHandle(session);
        return false;
    }

    HINTERNET request = WinHttpOpenRequest(connection, method, path, nullptr,
        WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
    if (!request) {
        WinHttpCloseHandle(connection);
        WinHttpCloseHandle(session);
        return false;
    }

    const std::wstring headers = L"X-Folio-Manager-Token: " + g_settings.managerToken
        + L"\r\nAccept: application/json\r\n";
    bool ok = WinHttpSendRequest(request, headers.c_str(), static_cast<DWORD>(headers.size()),
        WINHTTP_NO_REQUEST_DATA, 0, 0, 0) && WinHttpReceiveResponse(request, nullptr);
    if (ok) {
        DWORD size = sizeof(statusCode);
        WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &size, WINHTTP_NO_HEADER_INDEX);
        for (;;) {
            DWORD available = 0;
            if (!WinHttpQueryDataAvailable(request, &available) || available == 0) break;
            std::vector<char> bytes(available + 1, 0);
            DWORD read = 0;
            if (!WinHttpReadData(request, bytes.data(), available, &read) || read == 0) break;
            response += Utf8ToWide(std::string(bytes.data(), read));
            if (response.size() > 65536) break;
        }
    }
    WinHttpCloseHandle(request);
    WinHttpCloseHandle(connection);
    WinHttpCloseHandle(session);
    return ok;
}

DWORD JsonInteger(const std::wstring& json, const std::wstring& key) {
    const std::wstring marker = L"\"" + key + L"\"";
    size_t position = json.find(marker);
    if (position == std::wstring::npos) return 0;
    position = json.find(L':', position + marker.size());
    if (position == std::wstring::npos) return 0;
    position = json.find_first_of(L"0123456789", position + 1);
    if (position == std::wstring::npos) return 0;
    return static_cast<DWORD>(_wtoi(json.c_str() + position));
}

bool IsPortOpen(int port) {
    SOCKET socketHandle = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (socketHandle == INVALID_SOCKET) return false;
    u_long nonBlocking = 1;
    ioctlsocket(socketHandle, FIONBIO, &nonBlocking);

    sockaddr_in address = {};
    address.sin_family = AF_INET;
    address.sin_port = htons(static_cast<u_short>(port));
    InetPtonW(AF_INET, L"127.0.0.1", &address.sin_addr);
    connect(socketHandle, reinterpret_cast<sockaddr*>(&address), sizeof(address));

    fd_set writeSet;
    FD_ZERO(&writeSet);
    FD_SET(socketHandle, &writeSet);
    timeval timeout = { 0, 250000 };
    const int selected = select(0, nullptr, &writeSet, nullptr, &timeout);
    int error = 0;
    int errorSize = sizeof(error);
    if (selected > 0) getsockopt(socketHandle, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&error), &errorSize);
    closesocket(socketHandle);
    return selected > 0 && error == 0;
}

std::wstring ReadEnvironmentValue(const std::wstring& filename, const std::wstring& key) {
    std::wstring env;
    if (!ReadTextUtf8(filename, env)) return L"";
    std::wistringstream lines(env);
    std::wstring line;
    while (std::getline(lines, line)) {
        line = Trim(line);
        if (!StartsWithI(line, key + L"=")) continue;
        std::wstring value = Trim(line.substr(key.size() + 1));
        if (value.size() >= 2 && ((value.front() == L'"' && value.back() == L'"')
            || (value.front() == L'\'' && value.back() == L'\'')))
            value = value.substr(1, value.size() - 2);
        return value;
    }
    return L"";
}

int ReadPort() {
    const std::wstring filename = Join(g_settings.projectRoot,
        g_settings.useDockerCompose ? L"docker.env" : L".env");
    const std::wstring key = g_settings.useDockerCompose ? L"FOLIO_PORT" : L"PORT";
    const int port = _wtoi(ReadEnvironmentValue(filename, key).c_str());
    return port > 0 && port <= 65535 ? port : 5057;
}

Status GetDockerStatus() {
    if (!HasDockerConfiguration(g_settings.projectRoot))
        return { false, false, 0, false, false, L"compose.yaml or docker.env is missing." };

    const auto result = RunDockerCompose(
        { L"ps", L"--all", L"--format", L"{{.Service}}|{{.State}}|{{.Health}}", L"app" },
        3000, false);
    if (!result.success)
        return { false, false, 0, false, false, L"Docker Desktop or Docker Compose is unavailable." };

    const auto app = folio::compose::ParseAppStatus(result.output);
    return { app.running, app.found, 0, true, app.running && app.healthy,
        app.health.empty() ? (app.state.empty() ? L"stopped" : app.state) : app.health };
}

Status GetWindowsStatus() {
    DWORD code = 0;
    std::wstring response;
    if (HttpRequest(L"GET", L"/_folio-manager/status", code, response) && code == 200)
        return { true, true, JsonInteger(response, L"pid"), true, true, L"healthy" };
    const bool running = IsPortOpen(g_port);
    return { running, false, 0, true, false, running ? L"external" : L"stopped" };
}

Status GetStatus() {
    return g_settings.useDockerCompose ? GetDockerStatus() : GetWindowsStatus();
}

void CloseLauncherHandle() {
    if (g_launcher) {
        CloseHandle(g_launcher);
        g_launcher = nullptr;
    }
    g_launcherPid = 0;
}

bool LauncherRunning() {
    if (!g_launcher) return false;
    const DWORD result = WaitForSingleObject(g_launcher, 0);
    if (result == WAIT_TIMEOUT) return true;
    CloseLauncherHandle();
    return false;
}

Result StopFolio();

Result StartDockerFolio(bool rebuildImage) {
    Status status = GetDockerStatus();
    if (!status.available)
        return { false, status.detail };

    if (status.running && status.healthy && IsPortOpen(g_port))
        return { true, L"Folio Docker app is already running and healthy." };

    std::vector<std::wstring> arguments = { L"up", L"-d" };
    if (rebuildImage) arguments.push_back(L"--build");
    if (status.running && status.detail == L"unhealthy")
        arguments.push_back(L"--force-recreate");
    arguments.push_back(L"app");

    const auto started = RunDockerCompose(arguments, 600000);
    if (!started.success)
        return { false, L"Docker Compose could not start Folio. Open View Logs for details. "
            + Tail(started.output, 900) };

    const ULONGLONG deadline = GetTickCount64() + kStartupTimeoutMs;
    while (GetTickCount64() < deadline) {
        status = GetDockerStatus();
        if (!status.available) return { false, status.detail };
        if (status.running && status.healthy && IsPortOpen(g_port))
            return { true, L"Folio Docker app is running and healthy. MariaDB remains available." };
        Sleep(1000);
    }

    return { false, L"Folio's Docker app did not become healthy on 127.0.0.1:"
        + std::to_wstring(g_port) + L" within four minutes. Check Docker Desktop and View Logs." };
}

Result StartFolio(bool rebuildDockerImage = false) {
    const std::wstring folderProblem = ProjectFolderProblem(g_settings.projectRoot);
    if (!folderProblem.empty())
        return { false, L"Configured project folder is unavailable: " + folderProblem
            + L"\nPath: " + (g_settings.projectRoot.empty() ? L"(not set)" : g_settings.projectRoot)
            + L"\nUse Change project folder to select the Git checkout." };

    g_port = ReadPort();
    if (g_settings.useDockerCompose)
        return StartDockerFolio(rebuildDockerImage);

    Status status = GetStatus();
    if (status.running) {
        if (status.managed) return { true, L"Folio is already running." };
        return { false, L"Port " + std::to_wstring(g_port) + L" is already in use by another launcher or application. Stop it before using Folio Manager." };
    }
    if (LauncherRunning())
        return { false, L"Folio's launcher is already starting. Check the tray status and logs." };

    CloseLauncherHandle();
    const std::wstring startScript = Join(g_settings.projectRoot, L"Start.bat");
    wchar_t comspec[32768] = {};
    DWORD comspecLength = GetEnvironmentVariableW(L"ComSpec", comspec, static_cast<DWORD>(std::size(comspec)));
    const std::wstring shell = comspecLength > 0 && comspecLength < std::size(comspec) ? comspec : L"cmd.exe";
    const std::wstring commandLine = QuoteArgument(shell) + L" /d /s /c \""
        + QuoteArgument(startScript) + L" >> " + QuoteArgument(g_logPath) + L" 2>&1\"";

    STARTUPINFOW startup = {};
    startup.cb = sizeof(startup);
    startup.dwFlags = STARTF_USESHOWWINDOW;
    startup.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION process = {};
    std::vector<wchar_t> mutableCommand(commandLine.begin(), commandLine.end());
    mutableCommand.push_back(L'\0');
    auto environment = BuildEnvironment({
        L"FOLIO_MANAGER=1",
        L"FOLIO_MANAGER_TOKEN=" + g_settings.managerToken,
        L"FOLIO_SUPERVISED=1",
        L"OPEN_BROWSER=false",
    });

    if (!CreateProcessW(shell.c_str(), mutableCommand.data(), nullptr, nullptr, FALSE,
        CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT, environment.data(),
        g_settings.projectRoot.c_str(), &startup, &process)) {
        const DWORD error = GetLastError();
        return { false, L"Windows could not start Folio's Start.bat launcher (error " + std::to_wstring(error) + L")." };
    }
    CloseHandle(process.hThread);
    g_launcher = process.hProcess;
    g_launcherPid = process.dwProcessId;
    Log(L"Started Folio launcher PID " + std::to_wstring(g_launcherPid) + L" in " + g_settings.projectRoot);

    const ULONGLONG deadline = GetTickCount64() + kStartupTimeoutMs;
    while (GetTickCount64() < deadline) {
        if (!LauncherRunning())
            return { false, L"Folio's launcher stopped before the website became ready. Check manager logs." };
        status = GetStatus();
        if (status.running && status.managed)
            return { true, L"Folio is running." };
        Sleep(1000);
    }

    if (g_launcher && LauncherRunning()) {
        TerminateProcess(g_launcher, ERROR_TIMEOUT);
        WaitForSingleObject(g_launcher, 3000);
        CloseLauncherHandle();
    }
    return { false, L"Folio did not become ready within four minutes. Check manager logs." };
}

bool TerminateNodeProcess(DWORD processId) {
    if (!processId) return false;
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | SYNCHRONIZE,
        FALSE, processId);
    if (!process) return false;
    wchar_t image[32768] = {};
    DWORD size = static_cast<DWORD>(std::size(image));
    bool isNode = QueryFullProcessImageNameW(process, 0, image, &size)
        && _wcsicmp(wcsrchr(image, L'\\') ? wcsrchr(image, L'\\') + 1 : image, L"node.exe") == 0;
    bool terminated = isNode && TerminateProcess(process, ERROR_PROCESS_ABORTED);
    if (terminated) WaitForSingleObject(process, 3000);
    CloseHandle(process);
    return terminated;
}

Result StopFolio() {
    if (g_settings.useDockerCompose) {
        const Status status = GetDockerStatus();
        if (!status.available) return { false, status.detail };
        if (!status.running)
            return { true, L"Folio's Docker app is already stopped. MariaDB and persistent volumes remain available." };

        const auto stopped = RunDockerCompose({ L"stop", L"app" }, 120000);
        if (!stopped.success)
            return { false, L"Docker Compose could not stop the Folio app. Open View Logs for details. "
                + Tail(stopped.output, 700) };
        return { true, L"Folio app stopped. MariaDB and persistent data volumes remain running and unchanged." };
    }

    g_port = ReadPort();
    Status status = GetStatus();
    if (!status.running) {
        if (LauncherRunning()) {
            // Stop only the manager-owned cmd launcher, never its whole process tree.
            TerminateProcess(g_launcher, ERROR_PROCESS_ABORTED);
            WaitForSingleObject(g_launcher, 3000);
            CloseLauncherHandle();
        }
        return { true, L"Folio is already stopped. MariaDB remains running." };
    }
    if (!status.managed)
        return { false, L"Folio is running outside Folio Manager. Stop it using the launcher that started it." };

    const DWORD managedPid = status.pid;
    DWORD code = 0;
    std::wstring response;
    if (!HttpRequest(L"POST", L"/_folio-manager/stop", code, response) || (code != 202 && code != 409))
        Log(L"Graceful stop request did not return HTTP 202/409; waiting for the local server to stop.");

    const ULONGLONG deadline = GetTickCount64() + kStopTimeoutMs;
    while (GetTickCount64() < deadline) {
        status = GetStatus();
        if (!status.running) {
            if (g_launcher) WaitForSingleObject(g_launcher, 3000);
            if (g_launcher && WaitForSingleObject(g_launcher, 0) == WAIT_OBJECT_0)
                CloseLauncherHandle();
            return { true, L"Folio stopped. MariaDB remains running." };
        }
        Sleep(500);
    }

    Log(L"Graceful stop timed out; terminating only the managed Node.js process.");
    TerminateNodeProcess(managedPid);
    const ULONGLONG forceDeadline = GetTickCount64() + 5000;
    while (GetTickCount64() < forceDeadline) {
        status = GetStatus();
        if (!status.running) {
            if (g_launcher) WaitForSingleObject(g_launcher, 3000);
            if (g_launcher && WaitForSingleObject(g_launcher, 0) == WAIT_OBJECT_0)
                CloseLauncherHandle();
            return { true, L"Folio was stopped. MariaDB remains running." };
        }
        Sleep(250);
    }

    return { false, L"Folio could not be stopped safely. Check the manager logs and Windows Task Manager." };
}

bool IsExpectedOrigin(std::wstring remote) {
    remote = Lower(Trim(remote));
    while (!remote.empty() && remote.back() == L'/') remote.pop_back();
    const std::vector<std::wstring> accepted = {
        L"https://github.com/gurpreetsingh0098/local-design-library",
        L"https://github.com/gurpreetsingh0098/local-design-library.git",
        L"http://github.com/gurpreetsingh0098/local-design-library",
        L"http://github.com/gurpreetsingh0098/local-design-library.git",
        L"git@github.com:gurpreetsingh0098/local-design-library",
        L"git@github.com:gurpreetsingh0098/local-design-library.git",
        L"ssh://git@github.com/gurpreetsingh0098/local-design-library",
        L"ssh://git@github.com/gurpreetsingh0098/local-design-library.git",
    };
    return std::find(accepted.begin(), accepted.end(), remote) != accepted.end();
}

std::wstring FirstLine(const std::wstring& output) {
    const size_t end = output.find_first_of(L"\r\n");
    return Trim(output.substr(0, end));
}

Result UpdateFromGitHub() {
    const std::wstring folderProblem = ProjectFolderProblem(g_settings.projectRoot);
    if (!folderProblem.empty())
        return { false, L"Configured project folder is unavailable: " + folderProblem
            + L"\nPath: " + (g_settings.projectRoot.empty() ? L"(not set)" : g_settings.projectRoot) };

    auto branch = RunGit({ L"branch", L"--show-current" });
    if (!branch.success) return { false, L"Git could not read the current branch: " + branch.output };
    const std::wstring currentBranch = FirstLine(branch.output);
    if (currentBranch != L"main")
        return { false, L"Updates are only allowed from main. The current branch is '" + currentBranch + L"'. Switch to main with a clean working tree first." };

    auto remote = RunGit({ L"remote", L"get-url", L"origin" });
    if (!remote.success || !IsExpectedOrigin(FirstLine(remote.output)))
        return { false, L"The origin remote does not match the configured Folio GitHub repository. Update was refused." };

    auto workingTree = RunGit({ L"status", L"--porcelain", L"--untracked-files=normal" });
    if (!workingTree.success) return { false, L"Git could not inspect the working tree: " + workingTree.output };
    if (!Trim(workingTree.output).empty())
        return { false, L"There are local changes or untracked files. Commit, stash, or remove them before updating. No files were changed." };

    auto oldCommitResult = RunGit({ L"rev-parse", L"HEAD" });
    if (!oldCommitResult.success) return { false, L"Git could not identify the current commit: " + oldCommitResult.output };
    const std::wstring oldCommit = FirstLine(oldCommitResult.output);

    auto fetch = RunGit({ L"fetch", L"--prune", L"origin" }, 180000, true);
    if (!fetch.success)
        return { false, L"Could not fetch origin/main. Git could not authenticate or contact GitHub. Complete any Git Credential Manager sign-in window, or sign in to GitHub Desktop, then retry. " + fetch.output };

    auto counts = RunGit({ L"rev-list", L"--left-right", L"--count", L"HEAD...origin/main" });
    if (!counts.success) return { false, L"Could not compare local and remote main: " + counts.output };
    std::wistringstream countStream(counts.output);
    int ahead = -1, behind = -1;
    countStream >> ahead >> behind;
    if (ahead < 0 || behind < 0)
        return { false, L"Git returned an unexpected branch comparison: " + counts.output };
    if (ahead > 0)
        return { false, L"Local main contains commits that are not on GitHub. Update was refused to avoid discarding local commits." };
    if (behind == 0)
        return { true, L"Folio is already up to date with origin/main." };

    Result stopped = StopFolio();
    if (!stopped.success) return { false, L"Folio could not be stopped for its update: " + stopped.message };

    bool updateSucceeded = false;
    std::wstring failure;
    auto pull = RunGit({ L"pull", L"--ff-only", L"origin", L"main" }, 180000, true);
    if (!pull.success) {
        failure = L"Could not fast-forward main: " + pull.output;
    } else {
        auto changed = RunGit({ L"diff", L"--name-only", oldCommit, L"HEAD" });
        if (!changed.success) {
            failure = L"Could not inspect updated files: " + changed.output;
        } else if (g_settings.useDockerCompose) {
            const auto build = RunDockerCompose({ L"build", L"--pull", L"app" }, 600000);
            if (!build.success)
                failure = L"Docker image build failed. Open Folio Manager > View Logs for the full output.";
        } else {
            auto install = RunNpm(L"ci --include=dev", 480000);
            if (!install.success)
                failure = L"Dependency installation failed (exit code " + std::to_wstring(install.exitCode) + L"). Open Folio Manager > View Logs for the full npm output.";
            if (failure.empty()) {
                auto check = RunNpm(L"run check:update", 480000);
                if (!check.success)
                    failure = L"Update validation failed (exit code " + std::to_wstring(check.exitCode) + L"). Open Folio Manager > View Logs for the full npm output.";
            }
        }
        updateSucceeded = failure.empty();
    }

    if (!updateSucceeded) {
        Log(L"GitHub update failed: " + failure);
        auto rollback = RunGit({ L"reset", L"--hard", oldCommit }, 120000);
        if (!rollback.success) {
            Log(L"CRITICAL: rollback failed: " + rollback.output);
            return { false, L"Update failed and automatic rollback also failed. Do not run Folio until the checkout is inspected. " + failure };
        }
        if (!g_settings.useDockerCompose) {
            auto restore = RunNpm(L"ci --include=dev", 480000);
            if (!restore.success) Log(L"Dependency restoration after rollback failed: " + restore.output);
        }
        auto restarted = StartFolio(true);
        if (restarted.success)
            return { false, L"Update was rolled back. The previous version has been restored and restarted. " + failure };
        return { false, L"Update was rolled back, but the previous version could not restart. " + failure + L" " + restarted.message };
    }

    auto started = StartFolio();
    if (!started.success) {
        Log(L"New version could not start; rolling back to the previous commit.");
        auto rollback = RunGit({ L"reset", L"--hard", oldCommit }, 120000);
        if (!rollback.success)
            return { false, L"The new version failed to start and automatic rollback failed. Do not run Folio until the checkout is inspected. " + started.message };
        if (!g_settings.useDockerCompose) {
            auto restore = RunNpm(L"ci --include=dev", 480000);
            if (!restore.success) Log(L"Dependency restoration failed: " + restore.output);
        }
        auto restoredStart = StartFolio(true);
        if (restoredStart.success)
            return { false, L"The update was rolled back because the new version could not start. The previous version is running. " + started.message };
        return { false, L"The update was rolled back, but the previous version also failed to start. " + restoredStart.message };
    }
    return { true, g_settings.useDockerCompose
        ? L"Folio Docker image updated from GitHub, rebuilt, and restarted healthy."
        : L"Folio updated from GitHub, checked, and restarted." };
}

void Notify(const std::wstring& title, const std::wstring& message, DWORD flags = NIIF_INFO) {
    if (!g_trayAdded) return;
    g_tray.uFlags = NIF_INFO;
    wcsncpy_s(g_tray.szInfoTitle, title.c_str(), _TRUNCATE);
    wcsncpy_s(g_tray.szInfo, message.c_str(), _TRUNCATE);
    g_tray.dwInfoFlags = flags;
    g_tray.uTimeout = 3500;
    Shell_NotifyIconW(NIM_MODIFY, &g_tray);
}

void UpdateTrayStatus() {
    g_port = ReadPort();
    const Status status = GetStatus();
    std::wstring label;
    if (!status.available) {
        label = g_settings.useDockerCompose ? L"Folio Manager - Docker unavailable"
            : L"Folio Manager - Status unavailable";
    } else if (g_settings.useDockerCompose) {
        label = status.running
            ? (status.healthy ? L"Folio Manager - Docker healthy" : L"Folio Manager - Docker " + status.detail)
            : L"Folio Manager - Docker stopped";
    } else {
        label = status.running
            ? (status.managed ? L"Folio Manager - Running" : L"Folio Manager - External server")
            : L"Folio Manager - Stopped";
    }
    wcsncpy_s(g_tray.szTip, label.c_str(), _TRUNCATE);
    g_tray.uFlags = NIF_TIP;
    if (g_trayAdded) Shell_NotifyIconW(NIM_MODIFY, &g_tray);
}

void OpenLogs() {
    EnsureDirectory(Join(g_installDir, L"logs"));
    if (g_settings.useDockerCompose) {
        const auto result = RunDockerCompose(
            { L"logs", L"--tail", L"200", L"--no-color", L"app", L"db" }, 30000);
        if (!result.success)
            Log(L"Could not retrieve Docker app/database logs: " + Tail(result.output, 1000));
    }
    if (!FileExists(g_logPath)) {
        HANDLE file = CreateFileW(g_logPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
            CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    }
    ShellExecuteW(nullptr, L"open", L"notepad.exe", QuoteArgument(g_logPath).c_str(),
        g_installDir.c_str(), SW_SHOWNORMAL);
}

void OpenFolio() {
    g_port = ReadPort();
    Status status = GetStatus();
    if (!status.available) {
        Notify(L"Folio Manager", status.detail, NIIF_WARNING);
        return;
    }
    if (!status.running || (g_settings.useDockerCompose && !status.healthy)) {
        Result started = StartFolio();
        if (!started.success) {
            Notify(L"Folio Manager", started.message, NIIF_WARNING);
            return;
        }
    } else if (!g_settings.useDockerCompose && !status.managed) {
        Notify(L"Folio Manager",
            L"Folio is running outside Folio Manager. Stop the other launcher before managing it here.",
            NIIF_WARNING);
    }
    const std::wstring url = L"http://127.0.0.1:" + std::to_wstring(g_port) + L"/";
    ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}

void SetDockerMode(bool enabled) {
    if (g_busy || enabled == g_settings.useDockerCompose) return;

    const Status dockerStatus = GetDockerStatus();
    if (!dockerStatus.available) {
        Notify(L"Folio Manager", dockerStatus.detail, NIIF_WARNING);
        return;
    }
    if (enabled) {
        if (!dockerStatus.running) {
            g_port = ReadPort();
            const Status windowsStatus = GetWindowsStatus();
            if (windowsStatus.running) {
                Notify(L"Folio Manager",
                    L"Stop the Windows-launched Folio server before switching to Docker Compose.",
                    NIIF_WARNING);
                return;
            }
        }
    } else if (dockerStatus.running) {
        Notify(L"Folio Manager",
            L"Stop the Docker Folio app before switching back to Start.bat mode.",
            NIIF_WARNING);
        return;
    }

    const bool previous = g_settings.useDockerCompose;
    g_settings.useDockerCompose = enabled;
    if (!SaveSettings()) {
        g_settings.useDockerCompose = previous;
        Notify(L"Folio Manager", L"Could not save the runtime mode in settings.json.", NIIF_ERROR);
        return;
    }
    g_port = ReadPort();
    Log(enabled ? L"Runtime mode changed to Docker Compose." : L"Runtime mode changed to Windows Start.bat.");
    Notify(L"Folio Manager", enabled
        ? L"Docker Compose mode enabled."
        : L"Windows Start.bat mode enabled.");
    UpdateTrayStatus();
}

void RunDockerBackup() {
    if (g_busy || !g_settings.useDockerCompose) return;
    const Status status = GetDockerStatus();
    if (!status.available) {
        Notify(L"Folio Manager", status.detail, NIIF_WARNING);
        return;
    }

    g_busy = true;
    Notify(L"Folio Manager", L"Creating a MariaDB backup...");
    const auto backup = RunDockerCompose(
        { L"--profile", L"maintenance", L"run", L"--rm", L"db-tools", L"backup" }, 600000);
    Notify(L"Folio Manager", backup.success
        ? L"Database backup completed. See View Logs for the archive name and checksum."
        : L"Database backup failed. Open View Logs for details.",
        backup.success ? NIIF_INFO : NIIF_ERROR);
    g_busy = false;
    UpdateTrayStatus();
}

void SetAutoStart(bool enabled) {
    g_settings.autoStartFolio = enabled;
    if (!SaveSettings()) Notify(L"Folio Manager", L"Could not save settings.json.", NIIF_ERROR);
}

void SetWindowsStart(bool enabled) {
    if (!RegisterWindowsStartup(enabled)) {
        Notify(L"Folio Manager", L"Windows could not update the sign-in startup setting.", NIIF_ERROR);
        return;
    }
    g_settings.startWithWindows = enabled;
    SaveSettings();
    Notify(L"Folio Manager", enabled ? L"Manager will launch at Windows sign-in." : L"Manager will no longer launch at Windows sign-in.");
}

void ChangeProjectFolder() {
    const std::wstring selected = BrowseForFolder(g_settings.projectRoot);
    if (selected.empty()) return;
    if (!IsProjectFolder(selected)) {
        MessageBoxW(g_window,
            L"That folder is not a Local Design Library Git checkout. Select the folder containing Start.bat, server.ts, package.json and .git.",
            L"Folder not recognized", MB_ICONWARNING | MB_OK);
        return;
    }
    const std::wstring selectedRoot = FullPath(selected);
    if (g_settings.useDockerCompose && !HasDockerConfiguration(selectedRoot)) {
        MessageBoxW(g_window,
            L"Docker Compose mode requires compose.yaml and docker.env in the selected repository folder.",
            L"Docker configuration missing", MB_ICONWARNING | MB_OK);
        return;
    }
    const std::wstring previousRoot = g_settings.projectRoot;
    g_settings.projectRoot = selectedRoot;
    if (!SaveSettings()) {
        g_settings.projectRoot = previousRoot;
        MessageBoxW(g_window,
            L"Folio Manager could not save the selected project folder. The previous folder setting has been kept. Check the manager log and settings folder permissions.",
            L"Could not save project folder", MB_ICONERROR | MB_OK);
        Log(L"Could not persist selected project folder: " + selectedRoot);
        return;
    }

    std::wstring savedSettings;
    if (!ReadTextUtf8(g_settingsPath, savedSettings)
        || !SamePath(JsonStringProperty(savedSettings, L"ProjectRoot"), selectedRoot)) {
        g_settings.projectRoot = previousRoot;
        MessageBoxW(g_window,
            L"The selected folder could not be verified in settings.json. The previous folder setting has been kept.",
            L"Project folder was not saved", MB_ICONERROR | MB_OK);
        Log(L"Project folder settings read-back verification failed for: " + selectedRoot);
        return;
    }

    Log(L"Project folder saved and verified: " + selectedRoot);
    g_port = ReadPort();
    Notify(L"Folio Manager", L"Project folder saved and verified: " + selectedRoot);
}

void RunStartAction() {
    if (g_busy) return;
    g_busy = true;
    Result result = StartFolio();
    Notify(L"Folio Manager", result.message, result.success ? NIIF_INFO : NIIF_WARNING);
    g_busy = false;
    UpdateTrayStatus();
}

void RunStopAction() {
    if (g_busy) return;
    const wchar_t* stopPrompt = g_settings.useDockerCompose
        ? L"Stop only the Folio app container? MariaDB and both persistent data volumes will remain running."
        : L"Stop the Folio website server? MariaDB will remain running so the local database stays available.";
    if (MessageBoxW(g_window, stopPrompt,
        L"Stop Folio", MB_ICONQUESTION | MB_YESNO) != IDYES) return;
    g_busy = true;
    Result result = StopFolio();
    Notify(L"Folio Manager", result.message, result.success ? NIIF_INFO : NIIF_WARNING);
    g_busy = false;
    UpdateTrayStatus();
}

void RunRestartAction() {
    if (g_busy) return;
    g_busy = true;
    Result stopped = StopFolio();
    Result result = stopped.success ? StartFolio() : stopped;
    Notify(L"Folio Manager", result.success ? L"Folio restarted." : result.message,
        result.success ? NIIF_INFO : NIIF_WARNING);
    g_busy = false;
    UpdateTrayStatus();
}

void RunUpdateAction() {
    if (g_busy) return;
    const std::wstring prompt = g_settings.useDockerCompose
        ? L"Folio Manager will update the clean local main checkout from origin/main, build the Docker app image, and restart the app.\n\n"
          L"Only the app container is stopped during the update. MariaDB and persistent volumes remain running and unchanged.\n\n"
          L"Git Credential Manager may open a browser sign-in window if Git needs to re-authenticate.\n\nContinue?"
        : L"Folio Manager will update the local checkout from origin/main.\n\n"
          L"The website will be stopped during the update. Updates are refused when the "
          L"local Git branch is not main or when there are local source-code changes.\n\n"
          L"If Git needs to re-authenticate, Git Credential Manager may open a browser sign-in window.\n\n"
          L"Continue?";
    if (MessageBoxW(g_window, prompt.c_str(), L"Update Folio from GitHub",
        MB_ICONQUESTION | MB_YESNO) != IDYES) return;

    g_busy = true;
    Notify(L"Folio Manager", L"Checking GitHub and preparing the update...");
    Result result = UpdateFromGitHub();
    Notify(L"Folio Manager", result.message, result.success ? NIIF_INFO : NIIF_WARNING);
    g_busy = false;
    UpdateTrayStatus();
}

void RunExitAction() {
    if (g_exiting || g_busy) return;
    const wchar_t* exitPrompt = g_settings.useDockerCompose
        ? L"Exit Folio Manager and stop only the Folio app container? MariaDB and both persistent data volumes will remain running."
        : L"Exit Folio Manager and stop the Folio website server? MariaDB will remain running.";
    if (MessageBoxW(g_window, exitPrompt,
        L"Exit Folio Manager", MB_ICONQUESTION | MB_YESNO) != IDYES) return;
    g_busy = true;
    Result stopped = StopFolio();
    if (!stopped.success) {
        Notify(L"Folio Manager", stopped.message, NIIF_WARNING);
        g_busy = false;
        return;
    }
    g_exiting = true;
    DestroyWindow(g_window);
}

void ShowTrayMenu() {
    HMENU menu = CreatePopupMenu();
    if (!menu) return;

    const Status status = GetStatus();
    std::wstring statusText;
    if (!status.available) {
        statusText = g_settings.useDockerCompose ? L"Folio: Docker unavailable"
            : L"Folio: Status unavailable";
    } else if (g_settings.useDockerCompose) {
        statusText = status.running
            ? (status.healthy ? L"Folio: Docker healthy" : L"Folio: Docker " + status.detail)
            : L"Folio: Docker stopped";
    } else {
        statusText = !status.running ? L"Folio: Stopped"
            : status.managed ? L"Folio: Running" : L"Folio: Running (external launcher)";
    }

    const UINT disabled = g_busy || !status.available ? MF_GRAYED : 0;
    AppendMenuW(menu, MF_STRING | MF_GRAYED, kStatusId, statusText.c_str());
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (g_busy || !status.available ? MF_GRAYED : 0), kOpenId, L"Open Folio");
    const bool startDisabled = status.running
        && (!g_settings.useDockerCompose || status.healthy);
    AppendMenuW(menu, MF_STRING | (disabled || startDisabled ? MF_GRAYED : 0),
        kStartId, L"Start Folio");
    AppendMenuW(menu, MF_STRING | (disabled || !status.running || (!g_settings.useDockerCompose && !status.managed) ? MF_GRAYED : 0),
        kStopId, L"Stop Folio");
    AppendMenuW(menu, MF_STRING | (disabled || !status.running || (!g_settings.useDockerCompose && !status.managed) ? MF_GRAYED : 0),
        kRestartId, L"Restart Folio");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (disabled || (status.running && !status.managed && !g_settings.useDockerCompose) ? MF_GRAYED : 0),
        kUpdateId, L"Update from GitHub");
    AppendMenuW(menu, MF_STRING | (disabled || !g_settings.useDockerCompose ? MF_GRAYED : 0),
        kBackupId, L"Create database backup");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, kLogsId, L"View logs");
    AppendMenuW(menu, MF_STRING | (g_busy || !status.available ? MF_GRAYED : 0)
        | (g_settings.useDockerCompose ? MF_CHECKED : 0), kDockerModeId, L"Manage Docker Compose");
    AppendMenuW(menu, MF_STRING, kFolderId, L"Change project folder");
    AppendMenuW(menu, MF_STRING | (g_settings.autoStartFolio ? MF_CHECKED : 0), kAutoStartId, L"Start Folio automatically");
    AppendMenuW(menu, MF_STRING | (g_settings.startWithWindows ? MF_CHECKED : 0), kWindowsStartId, L"Launch Manager at Windows sign-in");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (g_busy ? MF_GRAYED : 0), kExitId, L"Exit (stop Folio)");

    POINT point = {};
    GetCursorPos(&point);
    SetForegroundWindow(g_window);
    TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_LEFTALIGN, point.x, point.y, 0, g_window, nullptr);
    PostMessageW(g_window, WM_NULL, 0, 0);
    DestroyMenu(menu);
}

LRESULT CALLBACK WindowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
    if (g_taskbarCreatedMessage && message == g_taskbarCreatedMessage) {
        // Explorer can restart independently of this process. Re-register the
        // notification-area icon so the manager does not require a restart.
        g_tray.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
        g_tray.hIcon = g_icon;
        g_tray.uCallbackMessage = kTrayMessage;
        g_trayAdded = Shell_NotifyIconW(NIM_ADD, &g_tray) == TRUE;
        if (g_trayAdded) {
            g_tray.uVersion = NOTIFYICON_VERSION_4;
            Shell_NotifyIconW(NIM_SETVERSION, &g_tray);
            UpdateTrayStatus();
        }
        return 0;
    }
    switch (message) {
    case WM_CREATE:
        SetTimer(window, kStatusTimer, 4000, nullptr);
        return 0;
    case kTrayMessage: {
        // NOTIFYICON_VERSION_4 packs the notification code in LOWORD(lParam)
        // and the icon ID in HIWORD(lParam). Comparing the entire lParam with
        // WM_RBUTTONUP/WM_CONTEXTMENU silently misses every modern tray event.
        const UINT eventCode = LOWORD(lParam);
        const UINT iconId = HIWORD(lParam);
        if (iconId != g_tray.uID) return 0;

        if (eventCode == WM_CONTEXTMENU || eventCode == WM_RBUTTONUP) {
            ShowTrayMenu();
        } else if (eventCode == WM_LBUTTONDBLCLK) {
            OpenFolio();
        }
        return 0;
    }
    case WM_TIMER:
        if (wParam == kStatusTimer && !g_busy && !g_exiting) UpdateTrayStatus();
        return 0;
    case WM_COMMAND:
        switch (LOWORD(wParam)) {
        case kOpenId: OpenFolio(); break;
        case kStartId: RunStartAction(); break;
        case kStopId: RunStopAction(); break;
        case kRestartId: RunRestartAction(); break;
        case kUpdateId: RunUpdateAction(); break;
        case kLogsId: OpenLogs(); break;
        case kFolderId: ChangeProjectFolder(); break;
        case kAutoStartId: SetAutoStart(!g_settings.autoStartFolio); break;
        case kWindowsStartId: SetWindowsStart(!g_settings.startWithWindows); break;
        case kExitId: RunExitAction(); break;
        case kDockerModeId: SetDockerMode(!g_settings.useDockerCompose); break;
        case kBackupId: RunDockerBackup(); break;
        }
        return 0;
    case WM_DESTROY:
        KillTimer(window, kStatusTimer);
        if (g_trayAdded) {
            Shell_NotifyIconW(NIM_DELETE, &g_tray);
            g_trayAdded = false;
        }
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(window, message, wParam, lParam);
}

bool CreateTrayWindow() {
    WNDCLASSEXW windowClass = {};
    windowClass.cbSize = sizeof(windowClass);
    windowClass.hInstance = g_instance;
    windowClass.lpfnWndProc = WindowProc;
    windowClass.lpszClassName = L"FolioManagerNativeTrayWindow";
    windowClass.hIcon = static_cast<HICON>(LoadImageW(g_instance, MAKEINTRESOURCEW(IDI_FOLIO_APP),
        IMAGE_ICON, 0, 0, LR_DEFAULTSIZE));
    windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    g_taskbarCreatedMessage = RegisterWindowMessageW(L"TaskbarCreated");
    if (!RegisterClassExW(&windowClass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS)
        return false;

    g_window = CreateWindowExW(0, windowClass.lpszClassName, L"Folio Manager",
        WS_OVERLAPPED, 0, 0, 0, 0, nullptr, nullptr, g_instance, nullptr);
    if (!g_window) return false;

    g_icon = static_cast<HICON>(LoadImageW(g_instance, MAKEINTRESOURCEW(IDI_FOLIO_APP),
        IMAGE_ICON, 0, 0, LR_DEFAULTSIZE));
    if (!g_icon) g_icon = LoadIconW(nullptr, IDI_APPLICATION);

    g_tray = {};
    g_tray.cbSize = sizeof(g_tray);
    g_tray.hWnd = g_window;
    g_tray.uID = 1;
    g_tray.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    g_tray.uCallbackMessage = kTrayMessage;
    g_tray.hIcon = g_icon;
    wcscpy_s(g_tray.szTip, L"Folio Manager - Starting");
    if (!Shell_NotifyIconW(NIM_ADD, &g_tray)) return false;
    g_trayAdded = true;
    g_tray.uVersion = NOTIFYICON_VERSION_4;
    Shell_NotifyIconW(NIM_SETVERSION, &g_tray);
    return true;
}

bool InitializePaths() {
    wchar_t localAppData[32768] = {};
    DWORD length = GetEnvironmentVariableW(L"LOCALAPPDATA", localAppData, static_cast<DWORD>(std::size(localAppData)));
    if (length == 0 || length >= std::size(localAppData)) {
        PWSTR known = nullptr;
        if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &known)) || !known)
            return false;
        g_localAppData = known;
        CoTaskMemFree(known);
    } else g_localAppData = localAppData;

    const std::wstring programsDirectory = Join(g_localAppData, L"Programs");
    g_installDir = Join(programsDirectory, L"Folio Manager");
    g_installedExe = Join(g_installDir, L"FolioManager.exe");
    g_settingsPath = Join(g_installDir, L"settings.json");
    g_legacySettingsPath = Join(Join(g_localAppData, L"FolioManager"), L"settings.json");
    g_logPath = Join(Join(g_installDir, L"logs"), L"manager.log");
    return EnsureDirectory(programsDirectory)
        && EnsureDirectory(g_installDir)
        && EnsureDirectory(Join(g_installDir, L"logs"));
}

int RunMessageLoop() {
    MSG message = {};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return static_cast<int>(message.wParam);
}

} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    g_instance = instance;
    SetProcessDPIAware();
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    WSADATA winsock = {};
    const bool winsockReady = WSAStartup(MAKEWORD(2, 2), &winsock) == 0;

    if (!InitializePaths()) {
        MessageBoxW(nullptr, L"Folio Manager could not initialize its per-user application folder.",
            L"Folio Manager", MB_ICONERROR | MB_OK);
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 1;
    }

    // Probe the shared mutex before replacing an installed binary. Release it
    // before relaunching the copied EXE, which must acquire the same mutex itself.
    SetLastError(ERROR_SUCCESS);
    HANDLE mutexProbe = CreateMutexW(nullptr, TRUE, kMutexName);
    const bool managerAlreadyRunning = !mutexProbe || GetLastError() == ERROR_ALREADY_EXISTS;
    if (managerAlreadyRunning) {
        MessageBoxW(nullptr,
            L"Folio Manager is already running. Right-click its existing tray icon, choose Exit, then run this updated EXE again.",
            L"Folio Manager is already running", MB_ICONINFORMATION | MB_OK);
        if (mutexProbe) CloseHandle(mutexProbe);
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 0;
    }
    ReleaseMutex(mutexProbe);
    CloseHandle(mutexProbe);

    if (!EnsureInstalled()) {
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 0;
    }

    SetLastError(ERROR_SUCCESS);
    g_mutex = CreateMutexW(nullptr, TRUE, kMutexName);
    if (!g_mutex || GetLastError() == ERROR_ALREADY_EXISTS) {
        MessageBoxW(nullptr,
            L"Folio Manager started in another process. Close the other tray icon and launch Folio Manager again.",
            L"Folio Manager is already running", MB_ICONINFORMATION | MB_OK);
        if (g_mutex) CloseHandle(g_mutex);
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 0;
    }

    if (!LoadSettings()) {
        MessageBoxW(nullptr, L"Folio Manager could not load or save its settings. See the manager log.",
            L"Folio Manager", MB_ICONERROR | MB_OK);
        ReleaseMutex(g_mutex);
        CloseHandle(g_mutex);
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 1;
    }

    if (!IsProjectFolder(g_settings.projectRoot)) {
        std::wstring selected;
        while (selected.empty()) {
            selected = BrowseForFolder(g_settings.projectRoot);
            if (selected.empty()) break;
            if (!IsProjectFolder(selected)) {
                MessageBoxW(nullptr,
                    L"Select the folder containing Start.bat, server.ts, package.json and .git.",
                    L"Folder not recognized", MB_ICONWARNING | MB_OK);
                selected.clear();
            }
        }
        if (selected.empty()) {
            ReleaseMutex(g_mutex);
            CloseHandle(g_mutex);
            if (winsockReady) WSACleanup();
            CoUninitialize();
            return 0;
        }
        g_settings.projectRoot = FullPath(selected);
        if (!g_modeSettingExists)
            g_settings.useDockerCompose = HasDockerConfiguration(g_settings.projectRoot);
        if (!SaveSettings()) {
            Log(L"Could not save project folder selected during first launch: " + g_settings.projectRoot);
            MessageBoxW(nullptr, L"Folio Manager could not save the selected project folder. Check the manager log and settings folder permissions.",
                L"Could not save project folder", MB_ICONERROR | MB_OK);
            ReleaseMutex(g_mutex);
            CloseHandle(g_mutex);
            if (winsockReady) WSACleanup();
            CoUninitialize();
            return 1;
        }
    }

    if (!RegisterWindowsStartup(g_settings.startWithWindows))
        Log(L"Could not apply the Windows sign-in startup preference.");

    if (!CreateTrayWindow()) {
        MessageBoxW(nullptr, L"Folio Manager could not create its system tray icon.",
            L"Folio Manager", MB_ICONERROR | MB_OK);
        ReleaseMutex(g_mutex);
        CloseHandle(g_mutex);
        if (winsockReady) WSACleanup();
        CoUninitialize();
        return 1;
    }

    UpdateTrayStatus();
    if (g_settings.autoStartFolio) {
        Result result = StartFolio();
        if (!result.success) Notify(L"Folio Manager", result.message, NIIF_WARNING);
        UpdateTrayStatus();
    }

    const int exitCode = RunMessageLoop();
    if (g_launcher) {
        if (WaitForSingleObject(g_launcher, 0) == WAIT_OBJECT_0)
            CloseLauncherHandle();
        else
            CloseLauncherHandle();
    }
    if (g_icon) DestroyIcon(g_icon);
    if (g_mutex) {
        ReleaseMutex(g_mutex);
        CloseHandle(g_mutex);
    }
    if (winsockReady) WSACleanup();
    CoUninitialize();
    return exitCode;
}
