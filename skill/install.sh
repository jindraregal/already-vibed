#!/bin/sh
# Installs the Been Vibed skill for Claude Code: one file in ~/.claude/skills/been-vibed/
set -e
dir="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}/been-vibed"
mkdir -p "$dir"
curl -fsSL "{{BASE}}/skill.md" -o "$dir/SKILL.md"
old="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}/already-vibed"
if [ -f "$old/SKILL.md" ]; then rm -f "$old/SKILL.md"; rmdir "$old" 2>/dev/null || true; echo "Removed the old already-vibed skill."; fi
echo "Installed: $dir/SKILL.md"
echo "Claude Code will now check {{BASE}} before you vibe-code something new."
echo "Optional MCP server: claude mcp add --transport http been-vibed {{BASE}}/mcp"
