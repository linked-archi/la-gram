/**
 * GitLab's REST API (v4): gitlab.com and self-managed GitLab, both at
 * `https://HOST/api/v4`. A token is a personal, project or group access token
 * with the `api` scope (`read_api` to open only — `read_repository` reaches the
 * Repository Files API alone, not the project, its branches or commits), sent as
 * `Authorization: Bearer`. The project is addressed by its URL-encoded path
 * (`group%2Fsub%2Frepo`).
 *
 * | | |
 * |---|---|
 * | default branch | `GET /projects/{id}` → `default_branch` |
 * | branch head | `GET /projects/{id}/repository/branches/{branch}` → `commit.id` |
 * | read | `GET /projects/{id}/repository/files/{path}?ref=` → base64 `content`, `last_commit_id` (the version) |
 * | read, no version | `GET /projects/{id}/repository/files/{path}/raw?ref=` — the text as it is, for a history |
 * | a commit's patch | `GET /projects/{id}/repository/commits/{sha}/diff?per_page=100&page=` → `new_path`, `new_file`, `deleted_file`, `renamed_file`, `diff`; `collapsed` or `too_large` where the diff is left out |
 * | commit | `POST /projects/{id}/repository/commits` — one `create` or `update` action with `last_commit_id` = the version replaced (400 when the file moved on); `start_sha` / `start_branch` for a new branch. The commit is the file's new version |
 * | files | `GET /projects/{id}/repository/tree?recursive=true&ref=`, paged |
 * | branches | `GET /projects/{id}/repository/branches`, paged |
 * | merge base | `GET /projects/{id}/repository/merge_base?refs[]=a&refs[]=b` → `id` |
 * | a file's commits | `GET /projects/{id}/repository/commits?ref_name={ref}&path={path}`, a page of 100 at a time |
 * | the open merge request | `GET /projects/{id}/merge_requests?state=opened&source_branch=&target_branch=` |
 * | open a merge request | `POST /projects/{id}/merge_requests` — `source_branch`, `target_branch`, `title`, `description` |
 * | the token's account | `GET /user` → `web_url`, `username`, `name`, `public_email`; the token needs `read_user`, `read_api` or `api` |
 *
 * A commit is written by the user from *Settings › You* (`author_name`, `author_email`) where they are known,
 * and else by the token's owner, who is its committer either way.
 *
 * No merge commit: a commit made through the REST API has one parent, so
 * *Update from main* commits to a new branch started from the other one's head
 * instead (`git-merge.ts`).
 *
 * The Commits API rather than the Repository Files API's `PUT`: it answers with
 * the commit, which is the file's version from then on.
 */
import {
  RestProvider,
  account,
  fromBase64,
  COMMITS_PER_PAGE,
  type CommitPage,
  type CommitResult,
  type FileChange,
  type FileList,
  type GitAccount,
  type GitFile,
  type MergeRequest,
  type MergeRequestChange,
  type FilePatch,
  PATCH_PAGES,
} from './provider.js';

interface CommitEntry {
  id: string;
  parent_ids?: string[];
  message?: string;
  title?: string;
  author_name?: string;
  authored_date?: string;
  committed_date?: string;
  web_url: string;
}

/** A file of a commit, as `GET /projects/{id}/repository/commits/{sha}/diff` lists them. */
interface DiffEntry {
  new_path: string;
  diff?: string;
  new_file?: boolean;
  deleted_file?: boolean;
  renamed_file?: boolean;
  collapsed?: boolean;
  too_large?: boolean;
}

interface GitLabMergeRequest {
  iid: number;
  title: string;
  web_url: string;
  source_branch: string;
  target_branch: string;
}

export class GitLabProvider extends RestProvider {
  private get project(): string {
    return encodeURIComponent(this.link.repository);
  }

  protected headers(): Record<string, string> {
    return { Accept: 'application/json' };
  }

  async defaultBranch(): Promise<string> {
    const project = await this.request<{ default_branch: string }>('GET', `/projects/${this.project}`, `the project ${this.link.repository}`);
    return project!.default_branch;
  }

  async branchHead(branch: string): Promise<string> {
    const found = await this.request<{ commit: { id: string } }>(
      'GET',
      `/projects/${this.project}/repository/branches/${encodeURIComponent(branch)}`,
      `the branch ${branch}`,
    );
    return found!.commit.id;
  }

  async readFile(ref: string, path: string): Promise<GitFile | undefined> {
    const file = await this.request<{ content: string; encoding: string; last_commit_id: string }>(
      'GET',
      `/projects/${this.project}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`,
      path,
      { missingOk: true },
    );
    if (file === undefined) return undefined;
    return { text: file.encoding === 'base64' ? fromBase64(file.content) : file.content, version: file.last_commit_id };
  }

  async readText(ref: string, path: string): Promise<string | undefined> {
    return this.request<string>(
      'GET',
      `/projects/${this.project}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`,
      path,
      { accept: '*/*', text: true, missingOk: true },
    );
  }

  async commitPatch(commit: string, path: string): Promise<FilePatch | undefined> {
    for (let page = 1; page <= PATCH_PAGES; page++) {
      const entries =
        (await this.request<DiffEntry[]>(
          'GET',
          `/projects/${this.project}/repository/commits/${encodeURIComponent(commit)}/diff?per_page=100&page=${page}`,
          `the commit ${commit.slice(0, 8)}`,
        )) ?? [];
      const entry = entries.find((e) => e.new_path === path);
      if (entry) {
        const status = entry.new_file ? 'added' : entry.deleted_file ? 'removed' : entry.renamed_file ? 'other' : 'modified';
        // Left out past the host's limits: `collapsed`, `too_large` (GitLab 18.4 says so), an empty diff before.
        const left = entry.collapsed === true || entry.too_large === true || !entry.diff;
        return { status, ...(left ? {} : { patch: entry.diff }) };
      }
      if (entries.length < 100) return undefined;
    }
    return undefined;
  }

  async commitFile(change: FileChange): Promise<CommitResult> {
    const branch = change.newBranch ?? change.branch;
    const start = change.newBranch
      ? change.startFrom
        ? { start_sha: change.startFrom }
        : { start_branch: change.branch }
      : {};
    const author = this.authorOf(change);
    const commit = await this.request<{ id: string; web_url: string }>(
      'POST',
      `/projects/${this.project}/repository/commits`,
      change.path,
      {
        body: {
          branch,
          commit_message: change.message,
          ...start,
          ...(author ? { author_name: author.name, ...(author.email ? { author_email: author.email } : {}) } : {}),
          actions: [
            {
              action: change.expectedVersion ? 'update' : 'create',
              file_path: change.path,
              content: change.text,
              ...(change.expectedVersion ? { last_commit_id: change.expectedVersion } : {}),
            },
          ],
        },
      },
    );
    return { version: commit!.id, commit: commit!.id, branch, webUrl: commit!.web_url };
  }

  async currentAccount(): Promise<GitAccount> {
    const user = await this.request<{ web_url: string; username?: string; name?: string; public_email?: string | null }>(
      'GET',
      '/user',
      'your account',
    );
    return account(user!.web_url, user!.username, user!.name, user!.public_email);
  }

  async listFiles(ref: string): Promise<FileList> {
    const { items, truncated } = await this.paged<{ path: string; type: string }>(
      `/projects/${this.project}/repository/tree?recursive=true&ref=${encodeURIComponent(ref)}`,
      `the branch ${ref}`,
    );
    return { paths: items.filter((e) => e.type === 'blob').map((e) => e.path), truncated };
  }

  async listBranches(): Promise<string[]> {
    const { items } = await this.paged<{ name: string }>(`/projects/${this.project}/repository/branches`, `the project ${this.link.repository}`);
    return items.map((b) => b.name);
  }

  async mergeBase(a: string, b: string): Promise<string> {
    const commit = await this.request<{ id: string }>(
      'GET',
      `/projects/${this.project}/repository/merge_base?refs%5B%5D=${encodeURIComponent(a)}&refs%5B%5D=${encodeURIComponent(b)}`,
      `the commits ${a.slice(0, 8)} and ${b.slice(0, 8)}`,
    );
    return commit!.id;
  }

  async fileCommits(ref: string, path: string, page = 1): Promise<CommitPage> {
    const entries =
      (await this.request<CommitEntry[]>(
        'GET',
        `/projects/${this.project}/repository/commits?ref_name=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=${COMMITS_PER_PAGE}&page=${page}`,
        `the history of ${path}`,
      )) ?? [];
    return {
      commits: entries.map((e) => ({
        commit: e.id,
        parents: e.parent_ids ?? [],
        author: e.author_name ?? '',
        date: e.authored_date ?? e.committed_date ?? '',
        message: e.message ?? e.title ?? '',
        webUrl: e.web_url,
      })),
      more: entries.length === COMMITS_PER_PAGE,
    };
  }

  async findMergeRequest(source: string, target: string): Promise<MergeRequest | undefined> {
    const open =
      (await this.request<GitLabMergeRequest[]>(
        'GET',
        `/projects/${this.project}/merge_requests?state=opened&source_branch=${encodeURIComponent(source)}&target_branch=${encodeURIComponent(target)}`,
        `the merge requests from ${source}`,
      )) ?? [];
    const found = open.find((m) => m.source_branch === source && m.target_branch === target);
    return found ? mergeRequest(found) : undefined;
  }

  async openMergeRequest(change: MergeRequestChange): Promise<MergeRequest> {
    const opened = await this.request<GitLabMergeRequest>(
      'POST',
      `/projects/${this.project}/merge_requests`,
      `a merge request from ${change.source} into ${change.target}`,
      { body: { source_branch: change.source, target_branch: change.target, title: change.title, description: change.description } },
    );
    return mergeRequest(opened!);
  }
}

function mergeRequest(m: GitLabMergeRequest): MergeRequest {
  return { number: m.iid, title: m.title, webUrl: m.web_url, source: m.source_branch, target: m.target_branch };
}
