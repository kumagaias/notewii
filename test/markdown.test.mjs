import assert from 'node:assert/strict';
import test from 'node:test';
import { INLINE, parseBlocks, safeHref } from '../src/markdown-parse.js';

test('markdown blocks: headings, numbered and task lists, quotes, code and rules', () => {
  const blocks = parseBlocks('## Top\n\n1. **one**\n2. two\n- [x] done\n- [ ] todo\n> quote\n```\n# not a heading\n```\n---\nplain\nline');
  assert.deepEqual(blocks.map((block) => block.type), ['heading', 'list', 'list', 'quote', 'code', 'rule', 'paragraph']);
  assert.deepEqual(blocks[0], { type: 'heading', level: 2, text: 'Top' });
  assert.equal(blocks[1].ordered, true);
  assert.deepEqual(blocks[2].items.map((item) => item.checked), [true, false]);
  assert.equal(blocks[4].text, '# not a heading');
  assert.deepEqual(blocks[6].lines, ['plain', 'line']);
});

test('inline tokens and links: only http(s) links are kept', () => {
  const tokens = [...'**b** *i* `c` [[Plan]] [x](https://example.com)'.matchAll(INLINE)].map((match) => match[0]);
  assert.deepEqual(tokens, ['**b**', '*i*', '`c`', '[[Plan]]', '[x](https://example.com)']);
  assert.equal(safeHref('https://example.com'), 'https://example.com/');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('data:text/html,hi'), null);
});
