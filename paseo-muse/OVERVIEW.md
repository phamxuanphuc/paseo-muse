# Muse Accounts

Manage Muse accounts and chat with a selected account from the Paseo sidebar. Check connections, see which accounts are busy, and keep separate conversations. The interface starts in Vietnamese. Choose EN for English account controls and chat.

## Setup

Use Paseo 0.21.3 or later. The plugin connects to a separate [Muse Workbench service](https://github.com/phamxuanphuc/paseo-muse#quick-start) on the daemon host at 127.0.0.1, port 3001 by default. The service requires Node.js 24 or later, Musebridge and a graphical Chrome or Chromium session. The release includes Musebridge. Tested on Linux with the web client.

Start Workbench before opening Accounts (Muse). Add an email address and complete verification directly in the host browser. Remote users need access to the host desktop. The plugin does not install a browser or collect verification codes.

## Data and controls

Workbench stores chat and job history, skill instructions and settings in SQLite on the host. Musebridge maintains separate local browser profiles. Prompts, selected attachments, quoted text and assigned instructions go to Muse. Files selected on Paseo Web pass through the daemon. Replies can include links, images or video loaded from external services.

The settings switch controls calls from separately registered MCP clients such as Claude Code and Codex. It starts enabled. Those clients can delegate tasks, read results and send files from the MCP host to Muse. Results may be shared with their model providers. Turning it off blocks subsequent MCP calls while active jobs and plugin chat continue. Only use the service on a trusted host with trusted clients.

A connection check skips busy accounts. Activity started directly on the Muse website may not appear. This is an independent integration.
