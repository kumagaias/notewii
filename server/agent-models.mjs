import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The models a person can pick in the app. No choice (null) leaves the CLI on its own default.
const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const claudeModels = [
  { id: 'fable', label: 'Fable' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];

export const isModelId = (value) => typeof value === 'string' && modelPattern.test(value);

/** The models Codex itself last listed for this sign-in. Only ids and names are read. */
export function parseCodexModels(text) {
  try {
    const { models } = JSON.parse(text);
    return models
      .filter((model) => model?.visibility === 'list' && isModelId(model.slug))
      .slice(0, 40)
      .map((model) => ({ id: model.slug, label: typeof model.display_name === 'string' ? model.display_name.slice(0, 80) : model.slug }));
  } catch {
    return [];
  }
}

/** Returns a function listing the models per agent; Codex's list is re-read only when its file changes. */
export function createModelList({ env = process.env } = {}) {
  const path = join(env.CODEX_HOME || join(env.HOME || homedir(), '.codex'), 'models_cache.json');
  let seen = null;
  let codex = [];
  return () => {
    try {
      const { mtimeMs } = statSync(path);
      if (mtimeMs !== seen) {
        codex = parseCodexModels(readFileSync(path, 'utf8'));
        seen = mtimeMs;
      }
    } catch {
      codex = [];
      seen = null;
    }
    return { codex, claude: claudeModels };
  };
}
