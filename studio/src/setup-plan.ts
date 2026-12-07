import { validateHostingConfig } from '@hien-nha/core-config';

// Pure, deterministic dry-run planning. Inputs are the already-loaded Studio
// state; nothing here performs network, provider, file or Git operations.
export const SETUP_MODES = ['static', 'full'] as const;
export type SetupMode = (typeof SETUP_MODES)[number];
export type StepStatus =
  'local-ok' | 'not-ready' | 'pending' | 'unverified' | 'consent' | 'info';
export type TargetKind =
  'missing' | 'invalid' | 'placeholder' | 'custom' | 'pages';
export interface SetupSource {
  siteId?: unknown;
  hosting?: unknown;
  revision?: unknown;
  coreVersion?: unknown;
  publicationEnabled?: unknown;
}

export const STEP_TEXT = {
  'target-pages':
    'Địa chỉ đã cấu hình hợp lệ theo dạng GitHub Pages. Đây chỉ là kiểm tra cấu hình cục bộ.',
  // Any non-Pages shape (workers.dev, custom domain, other host) is unsupported
  // here; the copy must not imply that one category is closer to ready.
  'target-custom':
    'Địa chỉ hợp lệ nhưng không phải dạng GitHub Pages. Bàn viết hiện chỉ hỗ trợ địa chỉ GitHub Pages; các địa chỉ khác (ví dụ workers.dev của Cloudflare hoặc tên miền riêng) chưa được hỗ trợ ở đây.',
  'target-placeholder':
    'Địa chỉ vẫn là ví dụ mẫu. Lưu địa chỉ GitHub của bạn ở mục 05 trước.',
  'target-invalid':
    'Cấu hình địa chỉ không hợp lệ. Lưu lại địa chỉ ở mục 05 trước.',
  'target-missing': 'Chưa đọc được địa chỉ đã lưu. Tải lại bản đã lưu.',
  'source-ok': 'Đã đọc các file đã lưu trong workspace.',
  'source-missing':
    'Không đọc được các file đã lưu. Tải lại bản đã lưu (xem Chi tiết nâng cao).',
  'static-no-backend':
    'Static Only dùng tài khoản GitHub của bạn; không cần thêm dịch vụ lưu bài hay đăng nhập riêng. Không nhập mật khẩu vào Bàn viết.',
  // Reused in Full Blog: Git disclosure applies to source, never to DB content.
  'static-visibility':
    'Trong Static Only, ONLY_ME chỉ ẩn bài khỏi website, không giữ bí mật: repository GitHub công khai và lịch sử Git vẫn có thể làm lộ bài, nháp và ảnh. Full Blog dự kiến cần quyền truy cập được bảo vệ thật (chưa có, chưa xác minh); nội dung riêng của Full Blog không bao giờ được đưa vào Git.',
  'static-local':
    'Chuẩn bị tại đây: lưu giao diện và bài viết, tạo bản xem trước rồi tự xem lại trước khi commit ở mục 07.',
  'full-runtime':
    'Full Blog chưa được bật trong Bàn viết này. Kế hoạch không tạo dịch vụ nào và không cần khóa hay mật khẩu.',
  'full-auth':
    'Đăng nhập bằng email cho bạn và người đọc — chưa thiết lập, chưa xác minh.',
  'full-owner':
    'Ai được xem bài: chỉ bạn, bạn bè, hay chặn người khác — phải được kiểm tra mỗi lần xem; chưa xác minh.',
  'full-data':
    'Bài và ảnh riêng tư chỉ người được phép mới xem được — chưa xác minh.',
  'full-session':
    'Rủi ro khi đăng nhập hết hạn hoặc dịch vụ gián đoạn — chưa đo, cần bạn chấp nhận rõ.',
  'full-cost': 'Chi phí và giới hạn gói miễn phí — chưa đo.',
  'full-recovery': 'Sao lưu và khôi phục cả bài lẫn ảnh — chưa kiểm tra.',
  'github-access':
    'Quyền trên repository GitHub và cài đặt Pages chưa được kiểm tra; trình hướng dẫn không truy cập GitHub.',
  // Neither source nor local Git evidence carries repository visibility,
  // provider identity/access or account plan, so this is never local-ok.
  'hosting-provider':
    'Nơi đặt website, repository công khai hay riêng tư, tài khoản và gói dịch vụ — chưa xác minh. Trình hướng dẫn không đoán từ địa chỉ và không liên hệ nhà cung cấp nào.',
  publication:
    'Xuất bản là quyết định riêng của bạn sau này ở mục 07. Trình hướng dẫn không bật xuất bản.',
  deploy: 'Chưa xác minh website đã deploy hay đang hoạt động.',
} as const;
export type StepId = keyof typeof STEP_TEXT;
export const STATUS_TEXT: Record<StepStatus, string> = {
  'local-ok': 'Đã kiểm tra cục bộ',
  'not-ready': 'Chưa sẵn sàng',
  pending: 'Chưa thực hiện',
  unverified: 'Chưa xác minh',
  consent: 'Bạn quyết định sau',
  info: 'Lưu ý',
};
export const SUMMARY_TEXT = {
  'not-ready': 'Chưa sẵn sàng: sửa các mục “Chưa sẵn sàng” trước.',
  'plan-only':
    'Chỉ là kế hoạch: kiểm tra cục bộ không xác nhận GitHub, nhà cung cấp, bảo mật hay website đã deploy.',
} as const;

export interface SetupPlan {
  mode: SetupMode;
  summary: keyof typeof SUMMARY_TEXT;
  target: TargetKind;
  facts: {
    siteId: string | null;
    address: string | null;
    coreVersion: string | null;
    revision: string | null;
    publication: boolean | null;
  };
  steps: { id: StepId; status: StepStatus }[];
}

const hex64 = /^[a-f0-9]{64}$/;
const semver = /^\d+\.\d+\.\d+$/;
const reserved =
  /(?:^|\.)(?:test|example|invalid|localhost|example\.(?:com|net|org))$/;
const pagesHost = /^[a-z0-9]+(?:-[a-z0-9]+)*\.github\.io$/;

export function isSetupMode(value: unknown): value is SetupMode {
  return SETUP_MODES.includes(value as SetupMode);
}

function classifyTarget(hosting: unknown) {
  if (hosting === undefined || hosting === null)
    return { kind: 'missing' as const, address: null };
  const result = validateHostingConfig(hosting);
  if (!result.success) return { kind: 'invalid' as const, address: null };
  const { origin, base } = result.data,
    host = new URL(origin).hostname,
    address = origin + base;
  if (reserved.test(host)) return { kind: 'placeholder' as const, address };
  const pages =
    pagesHost.test(host) &&
    (base === '/' || /^\/[a-z0-9]+(?:[.-][a-z0-9]+)*\/$/.test(base));
  return { kind: pages ? ('pages' as const) : ('custom' as const), address };
}

export function buildSetupPlan(
  source: SetupSource,
  mode: SetupMode,
): SetupPlan {
  const target = classifyTarget(source.hosting);
  const coreVersion =
    typeof source.coreVersion === 'string' && semver.test(source.coreVersion)
      ? source.coreVersion
      : null;
  const revision =
    typeof source.revision === 'string' && hex64.test(source.revision)
      ? source.revision.slice(0, 12)
      : null;
  const sourceOk = !!coreVersion && !!revision;
  const steps: SetupPlan['steps'] = [
    {
      id: `target-${target.kind}`,
      status: target.kind === 'pages' ? 'local-ok' : 'not-ready',
    },
    {
      id: sourceOk ? 'source-ok' : 'source-missing',
      status: sourceOk ? 'local-ok' : 'not-ready',
    },
  ];
  if (mode === 'static')
    steps.push(
      { id: 'static-no-backend', status: 'info' },
      { id: 'static-visibility', status: 'info' },
      { id: 'static-local', status: 'info' },
    );
  else
    steps.push(
      { id: 'full-runtime', status: 'info' },
      { id: 'full-auth', status: 'pending' },
      { id: 'full-owner', status: 'unverified' },
      { id: 'full-data', status: 'unverified' },
      { id: 'full-session', status: 'pending' },
      { id: 'full-cost', status: 'unverified' },
      { id: 'full-recovery', status: 'unverified' },
      // Full Blog source may live in a public or private repository (unknown
      // here); the text is qualified so ONLY_ME web-hiding is Static Only, and
      // private DB content never enters Git in either case.
      { id: 'static-visibility', status: 'info' },
    );
  steps.push(
    { id: 'github-access', status: 'unverified' },
    { id: 'hosting-provider', status: 'unverified' },
    { id: 'publication', status: 'consent' },
    { id: 'deploy', status: 'unverified' },
  );
  return {
    mode,
    summary: target.kind === 'pages' && sourceOk ? 'plan-only' : 'not-ready',
    target: target.kind,
    facts: {
      siteId:
        typeof source.siteId === 'string' ? source.siteId.slice(0, 100) : null,
      address: target.address,
      coreVersion,
      revision,
      publication:
        typeof source.publicationEnabled === 'boolean'
          ? source.publicationEnabled
          : null,
    },
    steps,
  };
}

// Read-only local workspace/Git observation. The Wizard only interprets the
// existing helper's GET /api/git-status view; it never runs Git or contacts a
// provider. A local result is an observation at click time, not readiness.
export type WorkspaceState =
  'idle' | 'cleared' | 'checking' | 'clean' | 'review' | 'not-ready';
export const WORKSPACE_TEXT: Record<WorkspaceState, string> = {
  idle: 'Chưa kiểm tra workspace. Bấm “Kiểm tra workspace” để đọc trạng thái Git trên máy này (chỉ đọc).',
  cleared:
    'Kết quả kiểm tra trước đã bị xóa vì dữ liệu, địa chỉ hoặc workspace có thể đã đổi. Bấm kiểm tra lại khi cần.',
  checking: 'Đang đọc trạng thái Git trên máy này…',
  clean:
    'Đã kiểm tra cục bộ: workspace Git đúng thư mục, nhánh main và repository khớp địa chỉ đã lưu; không có thay đổi cục bộ cần xem lại theo dữ liệu vừa đọc.',
  review:
    'Đã kiểm tra cục bộ, cần bạn xem lại: có file thay đổi hoặc commit mới so với bản theo dõi lưu trên máy. Tự xem và quyết định ở mục 07; trình hướng dẫn không commit hay push.',
  'not-ready':
    'Chưa sẵn sàng: không kiểm tra được workspace Git hoặc kết quả không khớp địa chỉ đã lưu. Xem hướng dẫn ở mục 07 (Git), sửa rồi bấm kiểm tra lại.',
};
export interface WorkspaceEvidence {
  kind: 'clean' | 'review' | 'not-ready';
  facts: {
    repository: string;
    head: string;
    upstream: string;
    ahead: number;
    changes: number;
  } | null;
}
const NOT_READY: WorkspaceEvidence = { kind: 'not-ready', facts: null };
const sha40 = /^[a-f0-9]{40}$/;
const gitStatuses = [' M', 'M ', 'MM', '??', ' A', 'A ', 'AM', ' D', 'D '];

/** Mirrors the helper's GitHub Pages owner/repository derivation; null if unsupported. */
export function expectedRepository(hosting: unknown): string | null {
  const result = validateHostingConfig(hosting);
  if (!result.success) return null;
  const { origin, base } = result.data;
  const match = /^https:\/\/([a-z0-9]+(?:-[a-z0-9]+)*)\.github\.io$/.exec(
    origin,
  );
  if (!match || (base !== '/' && !/^\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(base)))
    return null;
  return (
    match[1] +
    '/' +
    (base === '/' ? match[1] + '.github.io' : base.slice(1, -1))
  );
}

/** Validates untrusted git-status evidence against the saved source; fails closed. */
export function assessWorkspace(
  raw: unknown,
  source: SetupSource,
): WorkspaceEvidence {
  const repository = expectedRepository(source.hosting);
  if (!repository || !raw || typeof raw !== 'object' || Array.isArray(raw))
    return NOT_READY;
  const v = raw as Record<string, unknown>;
  const changes = v.changes;
  if (
    v.repository !== repository ||
    v.actionsUrl !== 'https://github.com/' + repository + '/actions' ||
    typeof v.head !== 'string' ||
    !sha40.test(v.head) ||
    typeof v.upstream !== 'string' ||
    !sha40.test(v.upstream) ||
    !Number.isInteger(v.ahead) ||
    (v.ahead as number) < 0 ||
    (v.ahead as number) > 20 ||
    // ahead 0 means HEAD is exactly the cached upstream, and vice versa.
    (v.ahead === 0) !== (v.head === v.upstream) ||
    typeof v.publicationEnabled !== 'boolean' ||
    (typeof source.publicationEnabled === 'boolean' &&
      v.publicationEnabled !== source.publicationEnabled) ||
    !Array.isArray(changes) ||
    changes.length > 500 ||
    !changes.every(
      (c) =>
        !!c &&
        typeof c === 'object' &&
        gitStatuses.includes((c as { status?: unknown }).status as string) &&
        typeof (c as { path?: unknown }).path === 'string' &&
        (c as { path: string }).path.length > 0 &&
        (c as { path: string }).path.length <= 4096,
    )
  )
    return NOT_READY;
  const ahead = v.ahead as number;
  return {
    kind: ahead === 0 && changes.length === 0 ? 'clean' : 'review',
    facts: {
      repository,
      head: (v.head as string).slice(0, 12),
      upstream: (v.upstream as string).slice(0, 12),
      ahead,
      changes: changes.length,
    },
  };
}

// Session resume: only a versioned mode plus a SHA-256 binding to the actual
// workspace header, current target, revision and Core version.
export const RESUME_KEY = 'hien-nha.setup-wizard.v1';
const RESUME_LIMIT = 200;

export async function setupBinding(
  workspace: unknown,
  source: SetupSource,
  subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null,
): Promise<string | null> {
  const hosting = validateHostingConfig(source.hosting);
  if (
    !subtle ||
    typeof workspace !== 'string' ||
    !hex64.test(workspace) ||
    !hosting.success ||
    typeof source.revision !== 'string' ||
    !hex64.test(source.revision) ||
    typeof source.coreVersion !== 'string' ||
    !semver.test(source.coreVersion)
  )
    return null;
  const material = JSON.stringify([
    'hien-nha-setup',
    1,
    workspace,
    hosting.data.origin,
    hosting.data.base,
    source.revision,
    source.coreVersion,
  ]);
  const digest = await subtle.digest(
    'SHA-256',
    new TextEncoder().encode(material),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function encodeResume(mode: SetupMode, binding: string): string {
  if (!isSetupMode(mode) || !hex64.test(binding))
    throw Error('Invalid setup resume state');
  return JSON.stringify({ v: 1, mode, binding });
}

/** null: nothing stored; 'invalid': discard; otherwise strictly validated. */
export function decodeResume(
  raw: unknown,
): { mode: SetupMode; binding: string } | null | 'invalid' {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string' || raw.length > RESUME_LIMIT) return 'invalid';
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return 'invalid';
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).sort().join(',') !== 'binding,mode,v' ||
    record.v !== 1 ||
    !isSetupMode(record.mode) ||
    typeof record.binding !== 'string' ||
    !hex64.test(record.binding)
  )
    return 'invalid';
  return { mode: record.mode, binding: record.binding };
}
