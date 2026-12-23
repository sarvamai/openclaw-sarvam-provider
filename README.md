# Sarvam AI Provider for OpenClaw

[Sarvam AI](https://www.sarvam.ai) serves Sarvam 105B and open-weight models from India through an
OpenAI-compatible chat API. This plugin adds Sarvam to [OpenClaw](https://openclaw.ai) as a model provider:
save your API key through normal model auth, then use model refs like `sarvam/sarvam-105b`.

Maintained by Sarvam AI.

| Property      | Value                                     |
| ------------- | ----------------------------------------- |
| Provider id   | `sarvam`                                  |
| Package       | `@sarvamai/openclaw-provider`             |
| Auth env var  | `SARVAM_API_KEY`                          |
| API           | OpenAI-compatible (`openai-completions`)  |
| Base URL      | `https://api.sarvam.ai/v2`                |
| Default model | `sarvam/sarvam-105b`                      |
| Requires      | OpenClaw 2026.12.12 or later              |

## Install

```bash
openclaw plugins install @sarvamai/openclaw-provider
openclaw gateway restart
```

## Setup

Create an API key in the [Sarvam dashboard](https://dashboard.sarvam.ai), then run:

```bash
openclaw onboard --auth-choice sarvam-api-key
```

To add the key to an existing setup without changing anything else:

```bash
openclaw models auth paste-api-key --provider sarvam
```

For scripted installs, accept the plugin's capabilities on install, since there is no prompt:

```bash
openclaw plugins install @sarvamai/openclaw-provider --accept-capabilities
openclaw onboard --non-interactive --accept-risk --skip-health \
  --auth-choice sarvam-api-key \
  --sarvam-api-key "$SARVAM_API_KEY"
```

Or set `SARVAM_API_KEY` in the Gateway's environment.

## Models

The plugin lists the serverless chat models from the public `https://api.sarvam.ai/v2/models` listing, so new
serverless Sarvam models appear without a plugin upgrade. The listing is fetched without your API key.
Provisioned Throughput models, which need a dedicated deployment, and non-chat models are not offered for chat.

| Model ref                                    | Input       | Context   | Thinking levels (default)    |
| -------------------------------------------- | ----------- | --------- | ---------------------------- |
| `sarvam/sarvam-105b`                         | text        | 128,000   | off, low, medium, high (low) |
| `sarvam/sarvam-105b-conversations`           | text        | 32,000    | off                          |
| `sarvam/glm5.3`                              | text        | 1,048,576 | low, high, max (high)        |
| `sarvam/glm5.3-flash`                        | text, image | 1,048,576 | low, high, max (high)        |
| `sarvam/deepseekv4.1-flash-1214`             | text, image | 1,048,576 | off, low, high, max (high)   |
| `sarvam/deepseekv4.1-flash-1017`             | text, image | 1,048,576 | off, low, high, max (high)   |
| `sarvam/deepseekv4.1-flash-1017-interactive` | text, image | 1,048,576 | off, low, high, max (high)   |
| `sarvam/qwen38-27b`                          | text, image | 262,144   | off, on (on)                 |
| `sarvam/gemma4`                              | text, image | 262,144   | off, low, high, max (off)    |

Choose a level with `/think <level>` or `openclaw agent --thinking <level>`. OpenClaw sends it as
`reasoning_effort`; `off` sends `none`, which turns reasoning off.

- GLM-5.3 and GLM-5.3 Flash always reason and accept only `low`, `high` and `max`. GLM-5.3 defaults to `high`
  here, not to the server's `max`: on long tasks, `max` can reason for tens of thousands of tokens more than `high`,
  and reasoning is billed as output. Short tasks use little reasoning at either level.
- Qwen 3.8 27B reasons unless thinking is off; it has no effort levels.
- Gemma 4 reasons only when you choose a level.
- Gemma 4 keeps its prompt cache per replica, so every turn of a session carries the same `x-session-affinity`
  header and reaches the same replica.
- The output cap is 131,072 tokens on GLM-5.3, GLM-5.3 Flash and DeepSeek V4.1 Flash, so long reasoning tasks reach
  the answer, 8,192 on Sarvam 105B Conversations and 32,768 on Sarvam 105B, Qwen 3.8 27B and Gemma 4, so a long prompt still
  fits their smaller windows. A listed model the catalog does not describe gets a quarter of its window. Reasoning counts toward the cap. A very long reasoning task on Qwen 3.8 27B can use it up before
  the answer.
- Sarvam 105B Conversations is the voice-agent variant and runs without reasoning.

Prices in the catalog are Sarvam's rupee list prices per million tokens, converted to US dollars at ₹94 per USD
(the rate of Sarvam's USD price view). Some models are on introductory pricing until the end of 2026; see
[Sarvam pricing](https://docs.sarvam.ai/api/getting-started/pricing) for current rates.

## Custom endpoint

To send requests through your own OpenAI-compatible gateway in front of Sarvam, set the provider base URL:

```json5
{
  models: {
    providers: {
      sarvam: {
        baseUrl: "https://llm-gateway.example.com/v2",
        models: [
          {
            id: "sarvam-105b",
            name: "Sarvam 105B",
            compat: { supportedReasoningEfforts: ["none", "low", "medium", "high"], defaultThinkingLevel: "low" },
          },
          {
            id: "glm5.3",
            name: "GLM-5.3",
            compat: {
              supportedReasoningEfforts: ["low", "high", "max"],
              thinkingLevels: ["low", "high", "max"],
              defaultThinkingLevel: "high",
            },
          },
        ],
      },
    },
  },
}
```

List the models you use under `models`. OpenClaw does not read a custom endpoint's model list, so a model left
out is sent without its catalog entry: no thinking levels, output cap or context window. Listed models keep their
output cap and context window, but not their thinking levels, so give each one its levels under `compat`:
`supportedReasoningEfforts` are the levels in the [Models](#models) table, with `off` written as `none`, and
`defaultThinkingLevel` is the default shown there. GLM-5.3 and GLM-5.3 Flash also need `thinkingLevels`, as in the
example: without it, OpenClaw accepts `off` for them and sends no level, so GLM keeps reasoning at the server's
default (`max` on GLM-5.3, `high` on GLM-5.3 Flash). Pick only levels from the table: on a custom endpoint, OpenClaw
may send a level outside it, such as `medium`, as a different level than the built-in catalog does.

For Qwen 3.8 27B, whose levels are off and on, add this entry to `models`:

```json5
{
  id: "qwen38-27b",
  name: "Qwen 3.8 27B",
  compat: {
    supportedReasoningEfforts: ["none"],
    thinkingLevels: ["off", "low"],
    thinkingLevelLabels: { low: "on" },
    defaultThinkingLevel: "low",
  },
}
```

Sarvam 105B Conversations needs no `compat`.

From OpenClaw 2026.12.18, GLM-5.3 and GLM-5.3 Flash fail without `compat`: OpenClaw sends `medium`, which they reject
with a 400. Other models answer without it, but may start at OpenClaw's default level, and `off` may not turn
reasoning off.

The key you saved for Sarvam is sent to that gateway with chat requests.

## What is sent where

Chat requests (your messages, tool definitions and results) and your API key go to
`https://api.sarvam.ai/v2/chat/completions`, or to your custom endpoint. The model listing request carries no key.
Requests carry `User-Agent: openclaw-sarvam-provider/<version>`. The plugin itself logs nothing and keeps no state
between turns.

## Known limitations

- **One Sarvam provider at a time.** The community package `openclaw-sarvam-provider` on npm also registers the
  `sarvam` provider id. Install only one of them.

## Compatibility

The plugin uses OpenClaw's provider SDK, which is versioned with OpenClaw. It declares OpenClaw 2026.12.12 as its
minimum (`openclaw.install.minHostVersion`). CI runs the tests against that minimum, the OpenClaw version the
plugin was built with and the latest release, and nightly against the latest release.

## Development

```bash
npm install
npm test            # offline tests
npm run typecheck
npm run build       # dist/index.js, loaded by OpenClaw at runtime
SARVAM_API_KEY=... npm run test:live   # checks the catalog against the live API
npx clawhub@0.28.0 package validate .  # ClawHub's plugin inspector
```

## Releasing

1. Run `npm version <version> --no-git-tag-version` (updates `package.json` and `package-lock.json`), add an entry
   whose heading is exactly `## <version>` (no brackets or date) to `CHANGELOG.md`, and merge to `main`.
2. A repo admin publishes a GitHub Release (not a prerelease) whose tag is that version, e.g. `0.1.1`, on `main`.
   Only admins can create version tags (ruleset `release-tags`). The [Publish workflow](.github/workflows/publish.yml)
   then tests, packs and publishes the `.tgz` to npm.
3. When that Publish run is green, publish the same `.tgz` to ClawHub by hand. Until then ClawHub, which
   `openclaw plugins install` uses by default, keeps serving the previous version. Publishing rights come from the
   `sarvamai` publisher on ClawHub, not from GitHub: whoever runs this must be a member of that publisher and logged in
   with `npx clawhub@0.28.0 login`.

   ```bash
   version=<version>
   commit="$(git ls-remote https://github.com/sarvamai/openclaw-sarvam-provider \
     "refs/tags/${version}^{}" "refs/tags/${version}" | tail -1 | cut -f1)"
   [ -n "$commit" ] || echo "No ${version} tag on GitHub yet: publish the GitHub Release (step 2) first."
   npm pack "@sarvamai/openclaw-provider@${version}"
   npx clawhub@0.28.0 package publish "./sarvamai-openclaw-provider-${version}.tgz" --owner sarvamai \
     --source-repo sarvamai/openclaw-sarvam-provider --source-ref "refs/tags/${version}" \
     --source-commit "$commit" --dry-run
   ```

   The commit comes from the release tag: npm records no `gitHead` for the `.tgz` the workflow publishes. The dry
   run checks the package, not the publisher: it doesn't verify `--owner` or your membership. If it looks right, run
   the last command again without `--dry-run`. ClawHub then runs security scans before the version becomes public.

Once a ClawHub trusted publisher is set up for this repo and the repo variable `CLAWHUB_PUBLISH` is `true`, the
workflow publishes to ClawHub as well, and step 3 is not needed. If npm then succeeds but ClawHub fails (inspector
findings, or the publication wait times out), use **Re-run failed jobs** on that run, or start the Publish workflow on
the tag with `dry_run` off. A new run sees the version already on npm and publishes only to ClawHub.

## Links

- [Sarvam API docs](https://docs.sarvam.ai)
- [Chat completions](https://docs.sarvam.ai/api-reference-docs/chat-completion/overview)
- [OpenClaw provider plugins](https://docs.openclaw.ai/plugins/sdk-provider-plugins)
- [Issues](https://github.com/sarvamai/openclaw-sarvam-provider/issues)

## License

MIT
