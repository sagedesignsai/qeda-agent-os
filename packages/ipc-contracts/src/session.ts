/** Chat session row shared by renderer copilots. */
export interface Session {
  id: string;
  title: string;
  project_id: string | null;
  context_json: string | null;
  created_at: number;
  updated_at: number;
}
