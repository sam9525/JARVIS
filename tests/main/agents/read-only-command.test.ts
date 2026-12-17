import { describe, expect, it } from "vitest";
import { readOnlyCommandDecision } from "../../../src/main/agents/read-only-command";

describe("readOnlyCommandDecision", () => {
  it.each([
    [
      'Get-ChildItem -Path "D:\\data\\Program\\JARVIS\\.worktrees\\progress\\src\\renderer\\progress" -Name; Select-String -Path "D:\\data\\Program\\JARVIS\\.worktrees\\progress\\src\\renderer\\App.tsx" -Pattern "fleet|showHome"',
    ],
    [
      'Select-String -Path "D:\\data\\Program\\JARVIS\\.worktrees\\progress\\tests\\**\\*" -Pattern "SHARED_PANELS|progress-toggle"',
    ],
    [
      'Select-String -Path "D:\\data\\Program\\JARVIS\\src\\renderer\\App.tsx" -Pattern "x" -Context 3,6',
    ],
    [
      'rg -n "SessionTabs|PeerSubTabs" D:\\data\\Program\\JARVIS\\src\\renderer\\App.tsx D:\\data\\Program\\JARVIS\\tests',
    ],
    [
      'Get-ChildItem -Recurse -Path "D:\\data\\Program\\JARVIS\\tests" -File | Where-Object { $_.FullName -match "terminal|ui" } | Select-Object FullName',
    ],
  ])("approves the logged peer commands: %s", (commandLine) => {
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it.each([
    ['Select-String -Path a -Pattern "a;b|c>d&e"'],
    ['rg "\\d{3}" src'],
    ['Get-ChildItem "C:\\dir\\"'],
    ['Select-String -Path a -Pattern "$env:USERNAME"'],
    ["Select-String -Path a -Pattern 'it''s $(ok) | fine'"],
    ['Select-String -Path a -Pattern "a#b"'],
    ['rg "#include" src'],
    ["Get-ChildItem C:\\a#b"],
  ])("keeps quoted separators and braces: %s", (commandLine) => {
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it.each([
    ["Select-String -Path a.ts -Pattern x | Select-Object -First 5"],
    ["Get-ChildItem | Sort-Object Name"],
    ['cd "C:\\My Folder"; rg foo'],
  ])("approves read pipelines: %s", (commandLine) => {
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it.each([
    ["select-string -path a -pattern b"],
    ["SELECT-STRING -Path a -Pattern b"],
    ["Rg.exe foo"],
    ["rg.exe foo"],
  ])("ignores case and .exe: %s", (commandLine) => {
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it.each([
    [
      "git diff HEAD~1",
      "git --no-pager -c core.fsmonitor=false diff --no-ext-diff --no-textconv HEAD~1",
    ],
    [
      "git -C D:\\x log -5",
      "git --no-pager -c core.fsmonitor=false -C D:\\x log --no-ext-diff --no-textconv --no-show-signature -5",
    ],
    ["git status", "git --no-pager -c core.fsmonitor=false status"],
    ["git.exe status", "git.exe --no-pager -c core.fsmonitor=false status"],
    [
      "git grep --or -e a -e b",
      "git --no-pager -c core.fsmonitor=false grep --or -e a -e b",
    ],
    [
      "git --no-pager show HEAD",
      "git --no-pager -c core.fsmonitor=false show --no-ext-diff --no-textconv --no-show-signature HEAD",
    ],
    [
      "git blame f",
      "git --no-pager -c core.fsmonitor=false blame --no-textconv f",
    ],
  ])("adds the git safety flags: %s", (input, expected) => {
    expect(readOnlyCommandDecision(input)).toEqual({
      verdict: "read",
      commandLine: expected,
    });
  });

  it.each([
    ["Select-String a b > out.txt"],
    ['Write-Output "$(Remove-Item x)"'],
    ['Write-Output "a`nb"'],
    ["& notepad"],
    ["Get-ChildItem | Where-Object { Remove-Item $_ }"],
    ["Get-ChildItem | Where-Object { $_.Delete() }"],
    ["rg --pre cat x"],
    ["rg --pre=cat x"],
    ["rg --pre-glob '*.pdf' x"],
    ["rg --pre-glob='*.pdf' x"],
    ["git diff --output=x"],
    ["git diff --output x"],
    ["git -c core.pager=evil log"],
    ["git diff --ext-diff"],
    ["git log --textconv"],
    ["Select-String 'a\\' > x"],
    ['Write-Output "${x}"'],
    ['Write-Output "@(1,2)"'],
    ["Write-Output (New-Item -Path x.txt)"],
    [
      "Write-Output $ExecutionContext.InvokeCommand.InvokeScript('New-Item x.txt')",
    ],
    ["git grep -Ovim x"],
    ["git grep -nO x"],
    ["git grep --open-files-in-pager=touch x"],
    ["git grep --open=touch x"],
    ["git grep --op x"],
    [
      "rg --hostname-bin=C:/Windows/System32/whoami.exe --hyperlink-format=file://{host}{path} hello .",
    ],
    ["rg --hostname-bin x foo"],
    ["rg --hyperlink-format=x foo"],
    ["git grep --textc a"],
    ["git grep --textconv a"],
  ])("refuses writes and programs as unsafe: %s", (commandLine) => {
    const result = readOnlyCommandDecision(commandLine);
    expect(result.verdict).toBe("unsafe");
  });

  it.each<[unknown]>([
    [""],
    [";"],
    ["Get-ChildItem;"],
    [42],
    [undefined],
    ['powershell -Command "Get-ChildItem"'],
    ["git checkout main"],
    ["Remove-Item x"],
    ["npm test"],
    ["Get-Content a | Out-File b"],
    ["Select-String 'a\\' x; Remove-Item x"],
    ['Select-String "abc'],
    ["Select-String 'abc"],
    ['Select-String -Path x -Pattern "a”; New-Item x.txt; “"'],
    ["Select-String -Path x -Pattern 'a’; New-Item x.txt; ‘'"],
    ["sort.exe -o out.txt C:/Windows/win.ini"],
    ["cat.exe x"],
    ['Get-ChildItem #"\nNew-Item pwned1.txt #"'],
    ["Get-ChildItem # note"],
    ['Select-String -Path a -Pattern "a\nb"'],
  ])("refuses what it cannot judge as unsure: %j", (commandLine) => {
    const result = readOnlyCommandDecision(commandLine);
    expect(result.verdict).toBe("unsure");
  });

  it.each([
    ["Get-ChildItem\nRemove-Item x", "unsure"],
    ["Get-ChildItem\r\nRemove-Item x", "unsure"],
  ])("splits on line breaks (unsure): %j", (commandLine, expected) => {
    expect(readOnlyCommandDecision(commandLine).verdict).toBe(expected);
  });

  it("splits on line breaks (CRLF as one separator)", () => {
    const commandLine = "Get-ChildItem\r\nSelect-String -Path a -Pattern b";
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it.each([
    [
      'Get-ChildItem | Where-Object { $_.Length -gt 100 -and !($_.Name -ilike "*.md") }',
    ],
    ["Get-ChildItem | ? { $_.PSIsContainer -eq $false }"],
    ['Get-ChildItem | Where-Object { !($_.Name -ilike "*.md") }'],
  ])("allows Where-Object comparison blocks: %s", (commandLine) => {
    expect(readOnlyCommandDecision(commandLine)).toEqual({
      verdict: "read",
      commandLine,
    });
  });

  it("reasons name the part and stay short", () => {
    const unsure = readOnlyCommandDecision("Get-ChildItem; npm test");
    expect(unsure.verdict).toBe("unsure");
    if (unsure.verdict !== "read") {
      expect(unsure.reason).toContain('"npm test"');
      expect(unsure.reason).toContain("not on its list");
    }

    const longUnsafe = `Select-String ${"a".repeat(200)} > out.txt`;
    const unsafe = readOnlyCommandDecision(longUnsafe);
    expect(unsafe.verdict).toBe("unsafe");
    if (unsafe.verdict !== "read") {
      const match = unsafe.reason.match(/"([^"]+)"/);
      expect(match).not.toBeNull();
      expect(match![1].length).toBeLessThanOrEqual(80);
    }
  });
});
