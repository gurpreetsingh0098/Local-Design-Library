#include "../compose-status.h"

#include <iostream>

int main() {
    int failures = 0;
    const auto check = [&failures](bool condition, const char* name) {
        if (!condition) {
            std::cerr << "FAIL: " << name << '\n';
            ++failures;
        }
    };

    const auto healthy = folio::compose::ParseAppStatus(L"db|running|healthy\napp|running|healthy\n");
    check(healthy.found && healthy.running && healthy.healthy, "find app and detect healthy state");
    check(healthy.state == L"running" && healthy.health == L"healthy", "retain state and health labels");

    const auto starting = folio::compose::ParseAppStatus(L"app|running|starting\n");
    check(starting.found && starting.running && !starting.healthy, "running remains distinct from healthy");

    const auto restarting = folio::compose::ParseAppStatus(L"app|restarting|\n");
    check(restarting.found && restarting.running && !restarting.healthy, "restarting remains active but unhealthy");

    const auto databaseOnly = folio::compose::ParseAppStatus(L"db|running|healthy\n");
    check(!databaseOnly.found && !databaseOnly.running, "ignore unrelated services");

    const auto exited = folio::compose::ParseAppStatus(L"app|exited|\n");
    check(exited.found && !exited.running && !exited.healthy, "exited app is stopped");

    const auto missing = folio::compose::ParseAppStatus(L"");
    check(!missing.found, "empty output means app is not listed");

    const auto windowsLines = folio::compose::ParseAppStatus(L"db|running|healthy\r\napp|running|healthy\r\n");
    check(windowsLines.found && windowsLines.healthy, "parse CRLF command output");

    if (failures == 0) std::cout << "Compose status tests passed (8 assertions).\n";
    return failures == 0 ? 0 : 1;
}
