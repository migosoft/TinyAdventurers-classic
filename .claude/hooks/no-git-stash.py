#!/usr/bin/env python3
"""PreToolUse hook on Bash (#514): refuses `git stash` in any form. Every worktree of this repo shares one stash list, so a pop
or apply can take another branch's entry. See CLAUDE.md, Gotchas.

Heredoc bodies and quoted strings are blanked before matching, so a commit message that mentions the words is not refused; a
quoted argument still counts as one word (`git -C "/a b" stash` is refused)."""
import json
import re
import sys

REASON = ("git stash is not used in this repo: all worktrees share one stash list, so a pop or apply can take another branch's "
          "entry. Make a WIP commit instead; to check whether a failure already existed, use a clean worktree of main (CLAUDE.md, Gotchas).")


def blanked(cmd: str) -> str:
    out, lines, i = [], cmd.split('\n'), 0
    while i < len(lines):
        line = lines[i]
        out.append(line)
        tags = re.findall(r"<<-?\s*['\"]?(\w+)['\"]?", line)
        i += 1
        for tag in tags:  # skip each heredoc's body up to its closing tag
            while i < len(lines) and lines[i].strip() != tag:
                i += 1
            i += 1
    text = '\n'.join(out)
    return re.sub(r"\"(?:\\.|[^\"\\])*\"|'[^']*'", 'Q', text)


def refuses(cmd: str) -> bool:
    return re.search(r"(^|[^\w-])git(\s+-\S+(\s+[^-\s]\S*)?)*\s+stash(?![\w-])", blanked(cmd)) is not None


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        yes = ['git stash', 'git stash pop -q', 'cd x && git -C "/a b" stash list', "git -C '/a b' stash", 'git -c a=b stash',
               'echo hi; git stash push -u -m x', 'git commit -m x && git stash']
        no = ['git status', 'grep stash file', 'git log --grep stash', 'git commit -m "no git stash here"',
              "git commit -q -F - <<'EOF'\nNo git stash: a hook\nEOF\ngit log", 'git reflog show refs/stash']
        bad = [c for c in yes if not refuses(c)] + [c for c in no if refuses(c)]
        print('ok' if not bad else f'wrong: {bad}')
        sys.exit(1 if bad else 0)
    cmd = (json.load(sys.stdin).get('tool_input') or {}).get('command') or ''
    if refuses(cmd):
        print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PreToolUse', 'permissionDecision': 'deny', 'permissionDecisionReason': REASON}}))
