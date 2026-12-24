# Wiring on our test machine (21 Dec 2026)

OpenShell 0.1.12 (push delivery), OpenClaw 2026.12.14, image `elf-sandbox:0.1` (docker/).

| Check | Result |
|---|---|
| `policies/elf-*.yaml` | accepted by OpenShell as written; only added read access to `/etc/profile`, `/etc/profile.d`, `/etc/bash.bashrc` to silence login-shell errors |
| Agent `exec hostname` | each elf prints the id of its own sandbox container |
| Cross-reads (same three files planted in all three sandboxes) | 3 allowed (own folder), 6 `Permission denied` |
| Mailroom agent asked to list the books and curl example.com | both denied |
| Lease with a test seal | no route before; open 1.1 s after the seal; courier agent paid (201); closed on "all paid" |
| Lease nobody used | closed as "expired" |
| Bank token (S4) | the sandbox env does not hold the real token; the proxy adds it only through the open lease |

## What had to change
- **One OpenClaw profile per elf** (`openclaw/setup.sh`). The OpenShell plugin takes one policy and one provider list per
  plugin instance, not per agent. OpenClaw also names the sandboxes itself (`oc-…`), so the Gatekeeper maps
  `elf-courier` to the real name through `GK_SANDBOXES`.
- **Leases use `policy set`, not `policy update --add-allow`**, which only extends a rule that already exists
  ("L7 target in rule … was not found").
- **`bankctl` is a static launcher.** OpenShell matches a script as its interpreter, so a lease would otherwise have to
  name `python3.12`, and any Python code in the sandbox could use the door.
- **The bank provider profile has no endpoints.** A profile with endpoints adds its own network rule, which would open
  the bank without a seal. The lease carries `credential_binding`, so the phone signs that too.
- **OpenClaw Code Mode is off** (`tools.codeMode.enabled: false`). In our first runs it was active although the docs give
  `false` as the default. It runs model-written JavaScript in `node:vm` on the host, outside every sandbox.

## Known limits
- One lease per sandbox at a time: closing one sets the base policy and closes any other open lease early (it fails
  closed). Batch the bills into one seal.
- If the Gatekeeper dies while a door is open, the door stays open until the Gatekeeper starts again; it then resets every
  door to its base policy and closes the lease on the chain.
- `GK_SANDBOXES` must name all three sandboxes: the reset and the network log need them.

## Optional: an OpenAI-compatible endpoint instead of Anthropic (21 Dec 2026, 23:06 CET)
`ELF_BASE_URL=http://IP:PORT/v1 ELF_MODEL=<id> BANK_HOST=… openclaw/setup.sh` writes a provider `elfllm`
(`api: openai-completions`, `auth: none`, so no API key is sent) and makes `elfllm/<id>` the primary model with
`fallbacks: []`. Without `ELF_BASE_URL` nothing changes (Anthropic, `claude-sonnet-5-6`). Policies and sandboxes are the same
in both cases.

Tested with `demo/stub_openai.py` (fixed answer) in throwaway profiles under a temporary HOME, with an empty environment
(no `ANTHROPIC_API_KEY`): `openclaw --profile mailroom agent --local` returned the stub's answer. The stub saw one
streamed `/v1/chat/completions` call from the host's own address (172.25.53.109), with no `Authorization` header and the
elf's 7 tools offered. The call comes from the OpenClaw process on the host, the same place the Anthropic calls come from;
the sandbox only runs the tools.

