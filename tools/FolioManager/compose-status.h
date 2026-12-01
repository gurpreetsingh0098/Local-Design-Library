#pragma once

#include <cwctype>
#include <sstream>
#include <string>
#include <utility>

namespace folio::compose {

struct AppStatus {
    bool found = false;
    bool running = false;
    bool healthy = false;
    std::wstring state;
    std::wstring health;
};

inline AppStatus ParseAppStatus(const std::wstring& output) {
    std::wistringstream lines(output);
    std::wstring line;
    while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == L'\r') line.pop_back();
        const auto separator = line.find(L'|');
        if (separator == std::wstring::npos) continue;
        const auto healthSeparator = line.find(L'|', separator + 1);
        if (healthSeparator == std::wstring::npos) continue;
        if (line.substr(0, separator) != L"app") continue;

        auto state = line.substr(separator + 1, healthSeparator - separator - 1);
        auto health = line.substr(healthSeparator + 1);
        for (auto& character : state) character = static_cast<wchar_t>(std::towlower(character));
        for (auto& character : health) character = static_cast<wchar_t>(std::towlower(character));

        const bool running = state == L"running" || state == L"restarting";
        return { true, running, health == L"healthy", std::move(state), std::move(health) };
    }
    return {};
}

} // namespace folio::compose
