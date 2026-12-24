/** Codebases attached to an outcome Project. Shared by Builder, Projects, Studio, Chat. */

export type CodeProjectSource = 'existing' | 'created' | 'clone';
export type CodeProjectIndexStatus =
  'not-indexed' | 'indexing' | 'ready' | 'error';

export interface CodeProject {
  id: string;
  project_id: string | null;
  name: string;
  directory: string;
  source: CodeProjectSource;
  remote_url: string | null;
  index_status: CodeProjectIndexStatus;
  indexed_files: number;
  indexed_at: number | null;
  index_error: string | null;
  created_at: number;
  updated_at: number;
}
