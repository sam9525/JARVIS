import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseShellCommand } from "../../../src/main/agents/shell-reads";

const none = { reads: [], searches: [] };

const fixtureCommand = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      path.join(__dirname, "..", "..", "fixtures", "codex", `${name}.json`),
      "utf8",
    ),
  ).tool_input.command;

describe("parseShellCommand", () => {
  it("reads the file of cat", () => {
    expect(parseShellCommand("cat src/a.ts")).toEqual({
      reads: ["src/a.ts"],
      searches: [],
    });
  });

  it("skips flag values without a path character in Get-Content", () => {
    expect(
      parseShellCommand("Get-Content -Path src\\a.ts -TotalCount 40"),
    ).toEqual({
      reads: ["src\\a.ts"],
      searches: [],
    });
  });

  it("never treats the sed script as a path", () => {
    expect(parseShellCommand("sed -n '1,80p' src/a.ts")).toEqual({
      reads: ["src/a.ts"],
      searches: [],
    });
  });

  it("takes the first non-flag word of rg as the pattern", () => {
    expect(parseShellCommand('rg -n "useHand" src')).toEqual({
      reads: [],
      searches: ["useHand"],
    });
  });

  it("treats git grep as a searcher", () => {
    expect(parseShellCommand("git grep foo")).toEqual({
      reads: [],
      searches: ["foo"],
    });
  });

  it("gives nothing for other git commands", () => {
    expect(parseShellCommand("git status")).toEqual(none);
  });

  it("splits a pipeline and a sequence", () => {
    expect(parseShellCommand("cat a.md | head -5; rg x .")).toEqual({
      reads: ["a.md"],
      searches: ["x"],
    });
  });

  it("removes a powershell wrapper", () => {
    expect(
      parseShellCommand(
        'powershell.exe -NoProfile -Command "Get-Content README.md"',
      ),
    ).toEqual({ reads: ["README.md"], searches: [] });
  });

  it("removes a bash wrapper and splits on &&", () => {
    expect(
      parseShellCommand('bash -lc "cat a.ts && grep -n foo b.ts"'),
    ).toEqual({
      reads: ["a.ts"],
      searches: ["foo"],
    });
  });

  it("gives nothing for npm test", () => {
    expect(parseShellCommand("npm test")).toEqual(none);
  });

  it.each([[""], [undefined], [42], [{}]])("gives nothing for %j", (input) => {
    expect(parseShellCommand(input)).toEqual(none);
  });

  it("does not split inside quotes", () => {
    expect(parseShellCommand('rg "a | b" src')).toEqual({
      reads: [],
      searches: ["a | b"],
    });
  });

  it("removes a wrapper at most once", () => {
    expect(parseShellCommand(`bash -c "bash -c 'cat a.ts'"`)).toEqual(none);
  });

  it("compares command names case-insensitively and without .exe", () => {
    expect(parseShellCommand("CAT.EXE a.ts")).toEqual({
      reads: ["a.ts"],
      searches: [],
    });
  });

  it("returns no duplicates", () => {
    expect(parseShellCommand("cat a.ts; cat a.ts; rg x; rg x")).toEqual({
      reads: ["a.ts"],
      searches: ["x"],
    });
  });

  it("uses the first non-flag word of a listing as its pattern", () => {
    expect(parseShellCommand("ls -la src")).toEqual({
      reads: [],
      searches: ["src"],
    });
    expect(parseShellCommand("ls")).toEqual(none);
  });

  it("accepts an array with a wrapper shape", () => {
    expect(parseShellCommand(["bash", "-lc", "cat a.ts"])).toEqual({
      reads: ["a.ts"],
      searches: [],
    });
  });

  it("joins a plain array with spaces", () => {
    expect(parseShellCommand(["cat", "src/a.ts"])).toEqual({
      reads: ["src/a.ts"],
      searches: [],
    });
  });

  it("gives nothing for an array with a non-string item", () => {
    expect(parseShellCommand(["cat", 5])).toEqual(none);
  });

  it("removes a wrapper once even when the array form was unwrapped", () => {
    expect(parseShellCommand(["bash", "-lc", "bash -c 'cat a.ts'"])).toEqual(
      none,
    );
  });

  it.each([
    ["cd src && cat a.ts", ["src/a.ts"]],
    ["cat a.ts; cd src; cat b.ts", ["a.ts", "src/b.ts"]],
    ['bash -lc "cd src && cat a.ts"', ["src/a.ts"]],
    ["cd src && cd main && cat a.ts", ["src/main/a.ts"]],
    ["cd /d/app && cat src/a.ts", ["/d/app/src/a.ts"]],
    ["cd src && cat /d/app/b.ts D:/app/c.ts", ["/d/app/b.ts", "D:/app/c.ts"]],
    ["cd $X && cat a.ts /d/app/b.ts", ["/d/app/b.ts"]],
    ["cd - && cat a.ts", []],
    ["cd ~/app && cat a.ts", []],
    ["cd && cat a.ts", []],
    ["pushd src; popd; cat a.ts", []],
    ["cat a.ts\ngit diff src/b.ts", ["a.ts"]],
    ["cat a.ts \\\n  b.ts", ["a.ts", "b.ts"]],
    ["cat a.ts || cat b.ts", ["a.ts", "b.ts"]],
    ["cat a.ts > out.ts", ["a.ts"]],
    ["cat a.ts >out.ts 2>err.txt", ["a.ts"]],
    ["cat a.ts >> log.ts", ["a.ts"]],
    ["cat a.ts 2> err.txt >>log.ts", ["a.ts"]],
    ["sl src; Pop-Location; Get-Content a.ts", []],
    ["cat src/?.ts `ls`/a.ts", []],
    ["bash -lc \"cat <<'EOF'\ncat src/x.ts\nEOF\ncat b.ts\"", ["b.ts"]],
    ['rg "<<EOF" src; cat a.ts', ["a.ts"]],
    ['cat a.ts <<< "text"; cat b.ts', ["a.ts", "b.ts"]],
    ["cat > new.ts <<'EOF'\ncat src/x.ts\nEOF\ncat b.ts", ["b.ts"]],
    ["cat <<-END\ncat src/x.ts\n\tEND\ncat b.ts", ["b.ts"]],
    ["cat a.ts 1> out.ts", ["a.ts"]],
    ["cat a.ts 1>out.ts 2>&1", ["a.ts"]],
    ["cat a.ts> out.ts", ["a.ts"]],
    ["cat a.ts>out.ts", ["a.ts"]],
    ["cat a.ts &> out.ts", ["a.ts"]],
    ["Get-Content a.ts *> out.ts", ["a.ts"]],
    ["Push-Location src; Get-Content a.ts", ["src/a.ts"]],
    ["Get-Content `\r\n  src/a.ts", ["src/a.ts"]],
    ["cat src/*.ts $F.ts", []],
    ["cat a.ts # why b.ts", ["a.ts"]],
    ["# don't stop\ncat a.ts\necho 'x'", ["a.ts"]],
    ["cat a#b.ts", ["a#b.ts"]],
    ['cat "src/my file.ts"', ["src/my file.ts"]],
  ])("reads of %j", (command, reads) => {
    expect(parseShellCommand(command).reads).toEqual(reads);
  });

  it("keeps the search after a folder change", () => {
    expect(parseShellCommand("cd src && rg foo .").searches).toEqual(["foo"]);
  });

  it("reads the recorded Codex read and search commands", () => {
    expect(parseShellCommand(fixtureCommand("pre-bash-read")).reads).toEqual([
      "README.md",
    ]);
    expect(
      parseShellCommand(fixtureCommand("pre-bash-search")).searches,
    ).toEqual(["greet"]);
  });

  it("skips the value of a search flag that takes one", () => {
    expect(parseShellCommand("rg -g '*.ts' -t ts foo src").searches).toEqual([
      "foo",
    ]);
  });

  it("takes the value of a named -Pattern as the Select-String search", () => {
    expect(parseShellCommand('Select-String -Path * -Pattern "greet"')).toEqual(
      { reads: [], searches: ["greet"] },
    );
    expect(parseShellCommand("sls -pattern foo -path src").searches).toEqual([
      "foo",
    ]);
    expect(
      parseShellCommand("select-string -PATTERN foo -Recurse").searches,
    ).toEqual(["foo"]);
  });

  it("skips the path parameters of Select-String before a positional pattern", () => {
    for (const param of [
      "-Path",
      "-LiteralPath",
      "-Include",
      "-Exclude",
      "-Filter",
      "-path",
      "-LITERALPATH",
    ])
      expect(
        parseShellCommand(`Select-String ${param} '*.js' greet`).searches,
      ).toEqual(["greet"]);
  });

  it("keeps a positional Select-String pattern", () => {
    expect(parseShellCommand("Select-String greet *.js").searches).toEqual([
      "greet",
    ]);
  });

  it("gives no search for a -Pattern with no value", () => {
    expect(parseShellCommand("Select-String -Path a.js -Pattern")).toEqual(
      none,
    );
  });
});
