import { createContext, useContext } from 'react';

const en = {
  // Shell
  personal: 'Personal', search: 'Search', notes: 'Notes', activity: 'Agent activity', approvals: 'Needs your approval',
  gaps: 'Evidence gaps', pages: 'Pages', newNote: 'New note', settings: 'Settings', footnote: 'Private by default',
  demoFootnote: 'Demo · resets on stop', expandSidebar: 'Expand sidebar', collapseSidebar: 'Collapse sidebar',
  saved: 'Saved', demo: 'Demo', findRelated: 'Find related notes', openAgent: 'Agent', closeAgent: 'Close agent',
  loadFailed: 'The local workspace could not be loaded. Start the app again to reconnect.', retry: 'Retry',
  opening: 'Opening your local workspace…', allCaughtUp: 'All caught up', gapsLede: 'Decisions or notes with nothing behind them.',
  untitled: 'Untitled', untitledNote: 'Untitled note', welcome: 'Welcome to Notewii', emptyWorkspace: 'Create a note with + to start.',
  edit: 'Edit', save: 'Save', cancel: 'Cancel', noteTitle: 'Note title', noteBody: 'Note body',
  bodyPlaceholder: 'Write a thought… Link another note with [[Note title]].', contextConnected: 'Context, connected',
  contextLoading: 'Loading connected context…', contextNone: 'No connections yet.', contextCounts: 'Connected to {parts}.',
  contextUnavailable: 'Connected context is unavailable: {error}', gapsUnavailable: 'Gaps are unavailable: {error}',
  relationshipsInWorkspace: 'Relationships in this workspace', nodesLinks: '{nodes} nodes · {links} links',
  // Toasts
  toastSaved: 'Saved on this device.', toastApproved: 'Approved. The note was updated.', toastRejected: 'Rejected. The note was not changed.',
  toastGapQueued: 'Added to the queue.', toastAgentOff: 'Local agent is off.', toastAgentOn: '{agent} is ready.',
  toastCopied: 'Copied.', toastNoClipboard: 'Clipboard access is unavailable in this browser.', rejectedReason: 'Rejected in Notewii.',
  requestFailed: 'The local request could not be completed.',
  // Agent panel
  agentTitle: 'Local agent', agentOff: 'Off', onThisDevice: 'on this device', closePanel: 'Close agent panel',
  askAbout: 'Ask about this note.', chatPlaceholder: '{title}\nEnter to send · Shift+Enter for a new line', openNoteFirst: 'Open a note first',
  messageLabel: 'Message to the agent', send: 'Send', stop: 'Stop', working: 'Working…', agentPicker: 'Agent', chooseAgent: 'Choose agent',
  notInstalled: 'not installed', noAgentInstalled: 'No agent installed.', queue: 'Queue', waiting: '{count} waiting', recent: '{count} recent',
  runState_running: 'running', runState_succeeded: 'done', runState_failed: 'failed', runState_stopped: 'stopped',
  status_queued: 'queued', status_in_progress: 'in progress', status_waiting_approval: 'waiting approval', status_succeeded: 'succeeded',
  status_blocked: 'blocked', status_failed: 'failed', status_pending: 'Pending', status_approved: 'approved', status_rejected: 'rejected',
  // Relate tools
  relatedNotes: 'Related notes', searchGraph: 'Search graph', relateStore: 'Relate store', searchGraphLabel: 'Search the Relate graph',
  clickToEdit: 'Click to edit',
  confidentialOff: 'Confidential', confidentialOn: 'Confidential', confidentialInherited: 'Confidential (from above)', confidentialHint: 'Mark this page as confidential: it and everything inside it are never sent to the AI.', confidentialInheritedHint: 'A page above this one is confidential, so this one is too.', confidentialNotice: 'Confidential. This page, and pages inside it, are never sent to the AI.', confidentialChat: 'Confidential pages are not sent to the AI.', privacySection: 'Private information', privacyHint: 'Before anything goes to the AI, these words are replaced with placeholders, and put back when its answer returns. Confidential pages are never sent.', privacyDetected: 'Detected without being listed: email addresses, phone numbers, card numbers, 12-digit ID numbers and API keys.', addTerm: 'Add', termPlaceholder: 'A client name, a project code…', removeTerm: 'Remove {term}', addSubpage: 'Add a page inside', rel_CHILD_OF: 'parent or sub-page', dbNew: 'New database “{title}”', newPage: 'New page “{title}”', newSubpage: 'New page “{title}” inside this page', dbChange: 'Changes to “{title}”', dbColumns: 'Columns', dbRows: '{count} rows to add', dbUpdates: '{count} rows to fill in', searchPages: 'Search pages', allPages: 'Pages', connectedPages: 'Connected pages', connectedVia: 'Connected to {title} · {how}', throughNode: 'through the {type} “{title}”', directLink: '{relation}', toNavigate: 'to move', toOpen: 'to open', searchLocal: 'Searches stay on this device', searchHint: 'Finds notes with the word and what they connect to', searchPlaceholder: 'Search notes and what they connect to', typeAWord: 'Type a word from a note.', noMatch: 'No note matches this search.',
  searchFailed: 'Search failed: {error}', startingNote: 'Starting note',
  // Settings and setup
  language: 'Language', agentSection: 'Local agent', agentHint: 'Runs on this device with only Notewii\'s tools. It uses your own plan.',
  autoApply: 'Apply the agent\'s changes automatically', autoApplyHint: 'Turn off to review each change in Needs your approval first. Applied changes are still recorded.',
  off: 'Off', notFound: 'Not found on PATH', windowsUnsupported: 'Not available on Windows yet.', ownSession: 'Use your own session via MCP:',
  copyHandoff: 'Copy handoff prompt', closeSettings: 'Close settings', setupTitle: 'Use a local agent?', useAgent: 'Use {agent}', notNow: 'Not now',
  agentsMissing: 'Codex or Claude Code was not found.', loadingSettings: 'Loading settings…',
  // Proposal
  proposedUpdate: 'Proposed note update', sample: 'Sample', sampleHint: 'Seeded sample, not written by an agent', task: 'Task',
  citedSources: '{count} cited sources', titleChange: 'Title change:', currentNote: 'Current note', proposed: 'Proposed',
  whyChange: 'Why this change', evidenceTrail: 'Evidence trail from Relate', noCitations: 'The agent cited no connected evidence. Check the note before approving.',
  noLongerConnected: 'No longer connected to this note', reject: 'Reject', approve: 'Approve update',
  impactTitle: 'If you approve, check these related notes', impactNone: 'No other note shares this note\'s decisions, evidence or links.',
  via: 'via {path}', linkedDirectly: 'linked directly',
  // Insights
  relateQuery: 'Relate query', relateQueries: 'Relate queries', howConnected: 'How is this connected to…', chooseNote: 'Choose another note',
  shortestConnection: 'Shortest connection', noConnection: 'No connection within six relationships.',
  addToGraph: 'Add to this note\'s graph', kind: 'Kind', title: 'Title', add: 'Add', added: '{kind} added.', addFailed: 'The item could not be added.',
  connectedDecision: 'Connected decision', decisionToValidate: 'Choose the decision it validates', supportsOptional: 'Supports a decision (optional)',
  quote: 'Quote', summary: 'Summary', result: 'Result', reviewHistory: 'Review history', noReviews: 'No reviews yet.', cited: 'Cited: {list}', reason: 'Reason: {text}',
  lookingForGaps: 'Looking for gaps…', none: 'None.', open: 'Open “{title}”', askAgent: 'Ask agent', linkNoteFirst: 'Link a note to this decision first',
  gap_decisionsWithoutEvidence: 'Decisions without evidence', gapHint_decisionsWithoutEvidence: 'Nothing supports these decisions.',
  gap_decisionsWithoutChecks: 'Decisions without a check', gapHint_decisionsWithoutChecks: 'No check validates these decisions.',
  gap_notesWithoutEvidence: 'Notes without evidence', gapHint_notesWithoutEvidence: 'No evidence within two relationships.',
  whyContext: 'Why this context?', connectedCount: '{count} connected', noConnectionsYet: 'No connections yet. Link another note with [[Note title]].',
  graphLabel: 'Graph of {count} items connected to {title}', missingLink: 'No note has this title yet',
  type_Note: 'Note', type_Decision: 'Decision', type_Evidence: 'Evidence', type_Check: 'Check', type_Task: 'Task', type_Proposal: 'Proposal', type_ReviewDecision: 'Review',
  untitledDatabase: 'Untitled database', newDatabase: 'New database', saving: 'Saving…', linkedNotes: 'Linked notes',
  noActivity: 'Nothing yet. Messages you send to the agent show up here.', collapse: 'Collapse', expand: 'Expand', close: 'Close',
  addEvidence: 'Add evidence', relateFooter: 'Found by following links in the local Relate graph.', showQuery: 'Show the Relate query',
  addHint: 'Record what backs this note. Agents cite these when they propose a change.',
  gapsHint: 'Decisions and notes with nothing recorded behind them yet. Ask the agent to look for support.', noGaps: 'Every decision and note has something behind it.',
  placeholder_Evidence: 'Interview 07: pricing call', placeholder_Decision: 'Price per workspace', placeholder_Check: 'Pricing page test',
  name: 'Name', newRow: 'New row', addProperty: 'Add property', propertyName: 'Property name', propertyKind: 'Type', selectOptions: 'Options, comma separated',
  noReply: 'No reply text. Open Details for the log.', details: 'Details', openRow: 'Open “{title}”', addRelation: 'Link a note', removeRelation: 'Remove {title}',
  kind_text: 'Text', kind_select: 'Select', kind_date: 'Date', kind_checkbox: 'Checkbox', kind_relation: 'Relation',
  type_Workspace: 'Workspace', type_Result: 'Result', type_Agent: 'Agent', type_Database: 'Database',
  rel_LINKS_TO: 'links to', rel_GROUNDED_IN: 'grounded in', rel_FOLLOWS_DECISION: 'follows', rel_SUPPORTS: 'supports', rel_SUPPORTED_BY: 'supported by',
  rel_INFORMS: 'informs', rel_NEEDS_CONTEXT: 'task for', rel_VALIDATES: 'validates', rel_HAS_PROPOSAL: 'proposal', rel_PROPOSES_CHANGE_TO: 'proposes a change to',
  rel_CREATED: 'created', rel_CITES: 'cites', rel_RELATES_TO: 'related to', rel_HAS_ROW: 'row of', rel_HAS_NOTE: 'in', rel_HAS_DATABASE: 'in',
  rel_APPROVES: 'approves', rel_REJECTS: 'rejects', rel_HAS_RESULT: 'result', rel_ASSIGNED_TO: 'assigned to', rel_UPDATES: 'updates',
};

const ja = {
  personal: '個人', search: '検索', notes: 'ノート', activity: 'エージェントの履歴', approvals: '承認待ち',
  gaps: '根拠の抜け', pages: 'ページ', newNote: '新しいノート', settings: '設定', footnote: 'Private by default',
  demoFootnote: 'デモ · 終了時にリセット', expandSidebar: 'サイドバーを開く', collapseSidebar: 'サイドバーを閉じる',
  saved: '保存済み', demo: 'デモ', findRelated: '関連ノートを探す', openAgent: 'エージェント', closeAgent: 'エージェントを閉じる',
  loadFailed: 'ワークスペースを読み込めませんでした。アプリを起動し直してください。', retry: '再試行',
  opening: 'ワークスペースを開いています…', allCaughtUp: '承認待ちはありません', gapsLede: '根拠のない決定やノートです。',
  untitled: '無題', untitledNote: '無題のノート', welcome: 'Notewii へようこそ', emptyWorkspace: '＋ でノートを作成して始めましょう。',
  edit: '編集', save: '保存', cancel: 'キャンセル', noteTitle: 'ノートのタイトル', noteBody: 'ノートの本文',
  bodyPlaceholder: '考えを書きましょう… [[ノート名]] で別のノートにリンクできます。', contextConnected: 'つながっている文脈',
  contextLoading: '文脈を読み込んでいます…', contextNone: 'まだつながりがありません。', contextCounts: '{parts} とつながっています。',
  contextUnavailable: '文脈を取得できません: {error}', gapsUnavailable: '根拠の抜けを取得できません: {error}',
  relationshipsInWorkspace: 'このワークスペースのつながり', nodesLinks: '{nodes} ノード · {links} リンク',
  toastSaved: 'このデバイスに保存しました。', toastApproved: '承認しました。ノートを更新しました。', toastRejected: '却下しました。ノートは変わっていません。',
  toastGapQueued: 'キューに追加しました。', toastAgentOff: 'ローカルエージェントをオフにしました。', toastAgentOn: '{agent} を使います。',
  toastCopied: 'コピーしました。', toastNoClipboard: 'このブラウザではクリップボードを使えません。', rejectedReason: 'Notewii で却下',
  requestFailed: 'ローカルの処理を完了できませんでした。',
  agentTitle: 'ローカルエージェント', agentOff: 'オフ', onThisDevice: 'このデバイス', closePanel: 'エージェントパネルを閉じる',
  askAbout: 'このノートについて質問できます。', chatPlaceholder: '{title}\nEnter で送信 · Shift+Enter で改行', openNoteFirst: '先にノートを開いてください',
  messageLabel: 'エージェントへのメッセージ', send: '送信', stop: '停止', working: '作業中…', agentPicker: 'エージェント', chooseAgent: 'エージェントを選択',
  notInstalled: '未インストール', noAgentInstalled: 'エージェントが見つかりません。', queue: 'キュー', waiting: '{count} 件待ち', recent: '最近 {count} 件',
  runState_running: '実行中', runState_succeeded: '完了', runState_failed: '失敗', runState_stopped: '停止',
  status_queued: '待機中', status_in_progress: '作業中', status_waiting_approval: '承認待ち', status_succeeded: '完了',
  status_blocked: '保留', status_failed: '失敗', status_pending: '承認待ち', status_approved: '承認', status_rejected: '却下',
  relatedNotes: '関連ノート', searchGraph: 'グラフ検索', relateStore: 'Relate ストア', searchGraphLabel: 'Relate グラフを検索',
  clickToEdit: 'クリックして編集',
  confidentialOff: '機密', confidentialOn: '機密', confidentialInherited: '機密（上のページから）', confidentialHint: 'このページを機密にします。このページと中のページは AI に送られません。', confidentialInheritedHint: '上のページが機密なので、このページも機密です。', confidentialNotice: '機密ページです。このページと中のページは AI に送られません。', confidentialChat: '機密ページの内容は AI に送られません。', privacySection: '機密情報', privacyHint: 'AI に送る前に、ここに登録した言葉を記号に置き換え、返ってきた答えで元に戻します。機密ページは送りません。', privacyDetected: '登録しなくても検出するもの：メールアドレス、電話番号、カード番号、12 桁の番号（マイナンバーなど）、API キー。', addTerm: '追加', termPlaceholder: '取引先名、プロジェクト名など', removeTerm: '{term} を削除', addSubpage: '中にページを追加', rel_CHILD_OF: '親子ページ', dbNew: '新しいデータベース「{title}」', newPage: '新しいページ「{title}」', newSubpage: 'このページの中に新しいページ「{title}」', dbChange: '「{title}」への変更', dbColumns: '列', dbRows: '{count} 行を追加', dbUpdates: '{count} 行の値を入力', searchPages: 'ページを検索', allPages: 'ページ', connectedPages: 'つながっているページ', connectedVia: '「{title}」とつながっています · {how}', throughNode: '{type}「{title}」経由', directLink: '{relation}', toNavigate: 'で移動', toOpen: 'で開く', searchLocal: '検索はこのデバイスの中だけで行います', searchHint: '言葉を含むノートと、そのつながりを探します', searchPlaceholder: 'ノートとそのつながりを検索', typeAWord: 'ノート内の言葉を入力してください。', noMatch: '一致するノートはありません。',
  searchFailed: '検索に失敗しました: {error}', startingNote: '起点のノート',
  language: '言語', agentSection: 'ローカルエージェント', agentHint: 'このデバイスで、Notewii のツールだけを使って動きます。利用枠はご自身のプランを使います。',
  autoApply: 'エージェントの変更を自動で反映', autoApplyHint: 'オフにすると、変更ごとに「承認待ち」で確認してから反映します。反映した変更は記録に残ります。',
  off: 'オフ', notFound: 'PATH に見つかりません', windowsUnsupported: 'Windows ではまだ使えません。', ownSession: '自分のセッションから MCP で使う場合:',
  copyHandoff: '引き継ぎプロンプトをコピー', closeSettings: '設定を閉じる', setupTitle: 'ローカルエージェントを使いますか？', useAgent: '{agent} を使う', notNow: '今はしない',
  agentsMissing: 'Codex も Claude Code も見つかりません。', loadingSettings: '設定を読み込んでいます…',
  proposedUpdate: 'ノートの更新提案', sample: 'サンプル', sampleHint: '最初から入っているサンプルです（エージェントの作成ではありません）', task: 'タスク',
  citedSources: '引用 {count} 件', titleChange: 'タイトルの変更:', currentNote: '現在のノート', proposed: '提案',
  whyChange: '変更の理由', evidenceTrail: 'Relate による根拠のつながり', noCitations: 'つながっている根拠の引用がありません。承認前にノートを確認してください。',
  noLongerConnected: 'このノートとのつながりがなくなりました', reject: '却下', approve: '承認して更新',
  impactTitle: '承認する前に、関連するノートも確認しましょう', impactNone: 'このノートと決定・根拠・リンクを共有するノートはありません。',
  via: '{path} 経由', linkedDirectly: '直接リンク',
  relateQuery: 'Relate のクエリ', relateQueries: 'Relate のクエリ', howConnected: 'ほかのノートとのつながり', chooseNote: 'ノートを選択',
  shortestConnection: '最短のつながり', noConnection: '6 ステップ以内のつながりはありません。',
  addToGraph: 'このノートのグラフに追加', kind: '種類', title: 'タイトル', add: '追加', added: '{kind}を追加しました。', addFailed: '追加できませんでした。',
  connectedDecision: 'つながる決定', decisionToValidate: '検証する決定を選択', supportsOptional: '裏付ける決定（任意）',
  quote: '引用', summary: '要約', result: '結果', reviewHistory: 'レビュー履歴', noReviews: 'まだレビューはありません。', cited: '引用: {list}', reason: '理由: {text}',
  lookingForGaps: '根拠の抜けを探しています…', none: 'ありません。', open: '「{title}」を開く', askAgent: 'エージェントに依頼', linkNoteFirst: '先にこの決定にノートをつないでください',
  gap_decisionsWithoutEvidence: '根拠のない決定', gapHint_decisionsWithoutEvidence: 'これらの決定を裏付けるものがありません。',
  gap_decisionsWithoutChecks: '検証のない決定', gapHint_decisionsWithoutChecks: 'これらの決定を検証するチェックがありません。',
  gap_notesWithoutEvidence: '根拠のないノート', gapHint_notesWithoutEvidence: '2 ステップ以内に根拠がありません。',
  whyContext: 'この文脈の理由', connectedCount: '{count} 件とつながり', noConnectionsYet: 'まだつながりがありません。[[ノート名]] で別のノートにリンクしましょう。',
  graphLabel: '{title} とつながる {count} 件のグラフ', missingLink: 'このタイトルのノートはまだありません',
  type_Note: 'ノート', type_Decision: '決定', type_Evidence: '根拠', type_Check: 'チェック', type_Task: 'タスク', type_Proposal: '提案', type_ReviewDecision: 'レビュー',
  untitledDatabase: '無題のデータベース', newDatabase: '新しいデータベース', saving: '保存中…', linkedNotes: 'リンクしているノート',
  noActivity: 'まだありません。エージェントに送ったメッセージがここに並びます。', collapse: '折りたたむ', expand: '展開', close: '閉じる',
  addEvidence: '根拠を追加', relateFooter: 'ローカルの Relate グラフのつながりをたどって見つけています。', showQuery: 'Relate のクエリを見る',
  addHint: 'このノートを裏付けるものを記録します。エージェントは変更を提案するときにこれを引用します。',
  gapsHint: 'まだ裏付けが記録されていない決定やノートです。エージェントに根拠を探してもらえます。', noGaps: 'すべての決定とノートに裏付けがあります。',
  placeholder_Evidence: 'インタビュー 07: 価格の相談', placeholder_Decision: 'ワークスペース単位の価格', placeholder_Check: '価格ページのテスト',
  name: '名前', newRow: '新規', addProperty: 'プロパティを追加', propertyName: 'プロパティ名', propertyKind: '種類', selectOptions: '選択肢（カンマ区切り）',
  noReply: '返答のテキストはありません。ログは「詳細」で確認できます。', details: '詳細', openRow: '「{title}」を開く', addRelation: 'ノートをつなぐ', removeRelation: '{title} を外す',
  kind_text: 'テキスト', kind_select: 'セレクト', kind_date: '日付', kind_checkbox: 'チェックボックス', kind_relation: 'リレーション',
  type_Workspace: 'ワークスペース', type_Result: '結果', type_Agent: 'エージェント', type_Database: 'データベース',
  rel_LINKS_TO: 'リンク', rel_GROUNDED_IN: '根拠', rel_FOLLOWS_DECISION: '従う決定', rel_SUPPORTS: '裏付け', rel_SUPPORTED_BY: '裏付け',
  rel_INFORMS: '関係するタスク', rel_NEEDS_CONTEXT: 'タスク', rel_VALIDATES: '検証', rel_HAS_PROPOSAL: '提案', rel_PROPOSES_CHANGE_TO: '変更の提案',
  rel_CREATED: '作成', rel_CITES: '引用', rel_RELATES_TO: '関連', rel_HAS_ROW: '行', rel_HAS_NOTE: '所属', rel_HAS_DATABASE: '所属',
  rel_APPROVES: '承認', rel_REJECTS: '却下', rel_HAS_RESULT: '結果', rel_ASSIGNED_TO: '担当', rel_UPDATES: '更新',
};

const dictionaries = { en, ja };
export const locales = ['en', 'ja'];

export function makeT(locale) {
  const dictionary = dictionaries[locale] ?? en;
  return (key, vars) => {
    let text = dictionary[key] ?? en[key] ?? key;
    if (vars) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
    return text;
  };
}

export function initialLocale() {
  try {
    const saved = window.localStorage.getItem('notewii.locale');
    if (locales.includes(saved)) return saved;
  } catch { /* Storage can be disabled. */ }
  return navigator.language?.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export const LocaleContext = createContext({ locale: 'en', t: makeT('en') });
export const useT = () => useContext(LocaleContext).t;
export const useLocale = () => useContext(LocaleContext).locale;
