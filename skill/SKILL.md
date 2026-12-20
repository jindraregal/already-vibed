---
name: been-vibed
description: Check whether somebody already built it before vibe-coding anything new. Use when the user is about to start a new app, tool, website, game, side project, CLI, browser extension, Claude Code plugin, skill or MCP server ("let's build", "make me an app that", "I want to vibe-code", "new project"). Asks the Been Vibed catalog, shows existing projects, gives a one-line roast and a better next step, then offers to list the user's own project. Skip for changes inside an existing project.
---

# Been Vibed

Before writing the first line of a new project, check if it already exists.

1. Put the user's idea in a few plain words (what it does, not how), then run:

   ```bash
   curl -s --get "{{BASE}}/api/search" --data-urlencode "q=<idea in a few words>" --data "format=text"
   ```

   (If the MCP server `been-vibed` is connected, call its `check_before_vibe_coding` tool instead.)

2. Show the user the top matches: name, link, traction, where it was discussed. At most 5.
3. Deliver the roast in one line. Aim it at the user about to rebuild, never at the authors listed. No emoji.
4. Suggest the next step from the answer: use or fork the best match, open an issue or a pull request there,
   or build only the difference the user can name in one sentence.
5. Ask whether to go on anyway.
6. Then ask: "Do you want your project in the Been Vibed catalog?" Only if the user says yes, collect the
   name, a public link (repo, site or demo), one or two sentences on what it does, and their e-mail, and send it:

   ```bash
   curl -s -X POST "{{BASE}}/api/projects" -H "content-type: application/json" \
     -d '{"name":"...","url":"https://...","description":"...","email":"...","author":"optional"}'
   ```

   (With the MCP server connected, call `submit_project` instead.) Tell the user to open the confirmation
   e-mail: nothing is published until they click the link. No public link yet? Offer it again once there is one.

If the catalog has nothing, say so in one line and continue with the task.
