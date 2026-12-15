# Muse Workbench

Manage multiple Muse accounts from Paseo or a local web app. Chat with a specific account, send files, and track parallel tasks from Codex or Claude Code over MCP.

[Download the latest release](https://github.com/phamxuanphuc/paseo-muse/releases/latest) · [Paseo setup](paseo-muse/OVERVIEW.md) · [Hướng dẫn tiếng Việt](docs/guide.vi.md)

## Quick start

Use Node.js 24+ and Chrome or Chromium on the Paseo host. Sign-in requires access to its desktop. The plugin requires Paseo 0.21.3+.

1. Extract `muse-workbench-full-*.tar.gz` on the host. If you cloned the repository, run `npm ci --omit=dev --ignore-scripts` first.
2. Run `npm start` in the project directory and leave it running. Open [Workbench](http://127.0.0.1:3001) to add an account and complete verification in the host browser.
3. To use the Paseo sidebar, run `paseo plugin add "$PWD/paseo-muse"` in a second terminal from the same directory.

For a demo with simulated accounts, run `npm run demo` and open [localhost on port 3000](http://127.0.0.1:3000).

## Connect an MCP client

Run the command for your client from the project directory, then start a new session.

```sh
codex mcp add muse-workbench -- node "$PWD/mcp.js"
claude mcp add --scope local muse-workbench -- node "$PWD/mcp.js"
```

Try asking “Which Muse accounts are idle?” Manage MCP access in **Settings → Plugins → Muse Accounts**.

## Data and privacy

Use a trusted host. Connected clients share account access. Prompts and selected files go to Muse. Preserve `data/` during upgrades or set `MUSE_DATA_DIR` to store history and settings elsewhere.

Independent integration powered by [Musebridge](https://github.com/VKirill/muse-ai-connector). See [third-party notices](THIRD_PARTY.md).
