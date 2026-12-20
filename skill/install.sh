#!/bin/sh
# Installs the Already Vibed skill for Claude Code: one file in ~/.claude/skills/already-vibed/
set -e
dir="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}/already-vibed"
mkdir -p "$dir"
curl -fsSL "{{BASE}}/skill.md" -o "$dir/SKILL.md"
echo "Installed: $dir/SKILL.md"
echo "Claude Code will now check {{BASE}} before you vibe-code something new."
echo "Optional MCP server: claude mcp add --transport http already-vibed {{BASE}}/mcp"
