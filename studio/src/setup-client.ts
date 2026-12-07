import { uiText } from './i18n';
import {
  RESUME_KEY,
  STATUS_TEXT,
  STEP_TEXT,
  SUMMARY_TEXT,
  WORKSPACE_TEXT,
  assessWorkspace,
  buildSetupPlan,
  expectedRepository,
  type WorkspaceEvidence,
  type WorkspaceState,
  decodeResume,
  encodeResume,
  isSetupMode,
  setupBinding,
  type SetupMode,
  type SetupSource,
} from './setup-plan';

const RESUME_TEXT = {
  checking: 'Đang kiểm tra lựa chọn đã nhớ trong phiên…',
  none: 'Chưa ghi nhớ lựa chọn trong phiên này.',
  saved: 'Đã ghi nhớ chế độ trong phiên này (không lưu nội dung hay địa chỉ).',
  restored:
    'Đã khôi phục chế độ đã chọn; kế hoạch được lập lại từ file hiện tại.',
  stale:
    'File, địa chỉ hoặc workspace đã đổi; lựa chọn cũ bị bỏ và kế hoạch được lập lại.',
  invalid: 'Dữ liệu phiên không hợp lệ đã bị bỏ.',
  unavailable:
    'Không thể ghi nhớ lựa chọn (thiếu định danh workspace hoặc bộ nhớ phiên).',
  reset: 'Đã quên lựa chọn đã nhớ.',
} as const;
type ResumeNote = keyof typeof RESUME_TEXT;

// Storage can be disabled or throw; failures only disable resume.
function session<T>(action: (storage: Storage) => T): T | undefined {
  try {
    return action(window.sessionStorage);
  } catch {
    return undefined;
  }
}

/** Existing session-guarded GET /api/git-status plus the response's workspace header. */
export type GitReader = () => Promise<{
  value: unknown;
  workspace: string | null;
}>;
const workspaceHash = /^[a-f0-9]{64}$/;

/**
 * Read-only dry-run UI over already loaded Studio state. The only request is
 * the explicit "Kiểm tra workspace" GET; nothing is polled, persisted or mutated.
 */
export function createSetupWizard(readGit?: GitReader) {
  const root = document.getElementById('setup-wizard');
  if (!root) return { update: () => {}, invalidate: () => {} };
  const el = (id: string) => document.getElementById(id) as HTMLElement;
  const radios = [
    ...root.querySelectorAll<HTMLInputElement>('input[name="setup-mode"]'),
  ];
  let source: SetupSource | undefined,
    key: string | undefined,
    binding: string | null = null,
    pending = false,
    generation = 0,
    mode: SetupMode = 'static',
    touched = false,
    note: ResumeNote = 'checking',
    workspace: string | null = null,
    // Git evidence lives in memory only and is bound to one request run.
    gitRun = 0,
    gitState: WorkspaceState = 'idle',
    evidence: WorkspaceEvidence | null = null;

  function invalidate() {
    gitRun++;
    evidence = null;
    if (gitState !== 'idle') gitState = 'cleared';
    drawGit();
  }
  async function check() {
    if (!source || !readGit || gitState === 'checking') return;
    const run = ++gitRun,
      capturedKey = key,
      capturedSource = source,
      expected = workspace;
    const current = () => run === gitRun && key === capturedKey;
    evidence = null;
    // Missing workspace binding or unsupported target fails closed, no request.
    if (
      !expected ||
      !workspaceHash.test(expected) ||
      !expectedRepository(capturedSource.hosting)
    ) {
      gitState = 'not-ready';
      drawGit();
      return;
    }
    gitState = 'checking';
    drawGit();
    let result: WorkspaceEvidence = { kind: 'not-ready', facts: null };
    try {
      const response = await readGit();
      if (!current()) return;
      if (response.workspace === expected)
        result = assessWorkspace(response.value, capturedSource);
    } catch {
      // Raw server/helper errors are never shown; section 07 has guidance.
      if (!current()) return;
    }
    evidence = result;
    gitState = result.kind;
    drawGit();
  }
  function drawGit() {
    const status = el('setup-git-status'),
      button = el('setup-git-check');
    uiText(status, WORKSPACE_TEXT[gitState]);
    status.dataset.state = gitState;
    status.setAttribute('aria-busy', String(gitState === 'checking'));
    button.setAttribute('aria-disabled', String(gitState === 'checking'));
    uiText(
      button,
      gitState === 'idle' ? 'Kiểm tra workspace' : 'Kiểm tra lại workspace',
    );
    const list = el('setup-git-facts'),
      facts = evidence?.facts;
    list.replaceChildren();
    list.hidden = !facts;
    if (!facts) return;
    for (const [label, value] of [
      ['Repository (cấu hình cục bộ)', facts.repository],
      ['HEAD cục bộ', facts.head],
      ['origin/main (bản lưu cục bộ)', facts.upstream],
      ['Commit mới so với origin/main (bản lưu)', String(facts.ahead)],
      ['File đã thay đổi', String(facts.changes)],
    ] as const) {
      const term = document.createElement('dt'),
        detail = document.createElement('dd');
      uiText(term, label);
      detail.dataset.ownerText = '';
      detail.textContent = value;
      list.append(term, detail);
    }
  }

  function persist() {
    if (pending) return;
    const current = binding;
    if (!current) {
      note = 'unavailable';
      return;
    }
    note = session((s) => {
      s.setItem(RESUME_KEY, encodeResume(mode, current));
      return true;
    })
      ? 'saved'
      : 'unavailable';
  }
  function reconcile(next: string | null) {
    pending = false;
    binding = next;
    const raw = session((s) => s.getItem(RESUME_KEY));
    const stored = raw === undefined ? undefined : decodeResume(raw);
    if (!next || stored === undefined) {
      if (stored) session((s) => s.removeItem(RESUME_KEY));
      note = 'unavailable';
    } else if (stored === 'invalid') {
      session((s) => s.removeItem(RESUME_KEY));
      note = 'invalid';
    } else if (stored && stored.binding === next) {
      if (!touched) mode = stored.mode;
      note = 'restored';
    } else if (stored) {
      session((s) => s.removeItem(RESUME_KEY));
      note = 'stale';
    } else note = 'none';
    if (touched) persist();
    draw();
  }
  function draw() {
    if (!source) return;
    const plan = buildSetupPlan(source, mode);
    for (const radio of radios) radio.checked = radio.value === mode;
    uiText(el('setup-summary'), SUMMARY_TEXT[plan.summary]);
    el('setup-summary').dataset.state = plan.summary;
    // Owner-provided target shown verbatim (data-owner-text, never translated).
    el('setup-target').textContent = plan.facts.address ?? '—';
    // Technical facts stay in the collapsed "advanced" section for troubleshooting.
    const facts: [string, string | null, boolean][] = [
      ['Định danh site', plan.facts.siteId, true],
      ['Địa chỉ đã cấu hình', plan.facts.address, true],
      ['Phiên bản Core', plan.facts.coreVersion, true],
      ['Bản đã lưu (revision)', plan.facts.revision, true],
      [
        'Xuất bản trong cấu hình',
        plan.facts.publication === null
          ? null
          : plan.facts.publication
            ? 'Đang bật — chưa xác minh deploy'
            : 'Đang tắt',
        false,
      ],
    ];
    const list = el('setup-facts');
    list.replaceChildren();
    for (const [label, value, owner] of facts) {
      const term = document.createElement('dt'),
        detail = document.createElement('dd');
      uiText(term, label);
      if (value === null) detail.textContent = '—';
      else if (owner) {
        // Workspace/owner values are shown verbatim and never translated.
        detail.dataset.ownerText = '';
        detail.textContent = value;
      } else uiText(detail, value);
      list.append(term, detail);
    }
    const steps = el('setup-steps');
    steps.replaceChildren();
    for (const step of plan.steps) {
      const item = document.createElement('li'),
        status = document.createElement('strong'),
        text = document.createElement('span');
      item.dataset.step = step.id;
      item.dataset.status = step.status;
      uiText(status, STATUS_TEXT[step.status]);
      uiText(text, STEP_TEXT[step.id]);
      item.append(status, ' ', text);
      steps.append(item);
    }
    uiText(el('setup-resume'), RESUME_TEXT[note]);
    drawGit();
  }
  for (const radio of radios)
    radio.addEventListener('change', () => {
      if (!radio.checked || !isSetupMode(radio.value)) return;
      mode = radio.value;
      touched = true;
      persist();
      draw();
    });
  el('setup-reset').addEventListener('click', (event) => {
    event.preventDefault();
    session((s) => s.removeItem(RESUME_KEY));
    mode = 'static';
    touched = false;
    note = 'reset';
    invalidate();
    draw();
  });
  el('setup-git-check').addEventListener('click', (event) => {
    event.preventDefault();
    void check();
  });
  return {
    /** Clears in-memory Git evidence; called before any Studio mutation/reload. */
    invalidate,
    /** Called on every Studio state render; source changes recompute the plan. */
    update(next: SetupSource, actual: string | null) {
      source = next;
      const nextKey = JSON.stringify([
        actual,
        next.siteId,
        next.hosting,
        next.revision,
        next.coreVersion,
        next.publicationEnabled,
      ]);
      if (nextKey !== key) {
        // Source/target/revision/workspace change discards any observation.
        if (key !== undefined) invalidate();
        key = nextKey;
        workspace = actual;
        binding = null;
        pending = true;
        mode = 'static';
        touched = false;
        note = 'checking';
        const current = ++generation;
        // Only the newest state may apply its async digest result.
        setupBinding(workspace, next).then(
          (value) => current === generation && reconcile(value),
          () => current === generation && reconcile(null),
        );
      }
      draw();
    },
  };
}
