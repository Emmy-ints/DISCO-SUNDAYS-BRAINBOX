import { createClient } from "@/lib/supabase/server";
import { canModerateComments, type MembershipRole } from "@/lib/permissions/roles";
import { createCommentAction, deleteCommentAction, updateCommentAction } from "@/lib/comments/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type CommentParent = { contact_id: string } | { project_id: string } | { task_id: string };

type CommentThreadProps = {
  parent: CommentParent;
  /** Path to revalidate after a comment is added/edited/deleted (the page this thread is embedded in). */
  redirectPath: string;
  currentUserId: string;
  currentUserRole: MembershipRole[];
};

/**
 * Shared comment thread, embedded on contact/project/task detail pages.
 * No client-side state: an author's own comment always renders as an
 * inline editable textarea (not a separate "edit mode" toggle) so this
 * stays a plain Server Component — a deliberate simplicity trade-off.
 */
export async function CommentThread({ parent, redirectPath, currentUserId, currentUserRole }: CommentThreadProps) {
  const [column, parentId] = Object.entries(parent)[0] as [
    "contact_id" | "project_id" | "task_id",
    string,
  ];

  const supabase = await createClient();
  const { data: comments, error } = await supabase
    .from("comments")
    .select("*")
    .eq(column, parentId)
    .order("created_at");

  if (error) throw new Error(error.message);

  const authorIds = [...new Set((comments ?? []).map((comment) => comment.author_id))];
  // No direct FK between comments.author_id and profiles.id for PostgREST
  // to embed (same limitation as tasks.assignee_id) — two queries instead.
  const { data: authors } = authorIds.length
    ? await supabase.from("profiles").select("id, email, full_name").in("id", authorIds)
    : { data: [] as { id: string; email: string; full_name: string | null }[] };
  const authorById = new Map((authors ?? []).map((author) => [author.id, author]));

  const canModerate = canModerateComments(currentUserRole);

  return (
    <div className="flex flex-col gap-4">
      {comments && comments.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {comments.map((comment) => {
            const author = authorById.get(comment.author_id);
            const isAuthor = comment.author_id === currentUserId;
            const canDeleteThis = isAuthor || canModerate;

            return (
              <li key={comment.id} className="rounded-md border px-3 py-2 text-sm">
                <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{author?.full_name || author?.email || "Unknown"}</span>
                  <span>
                    {new Date(comment.created_at).toLocaleString()}
                    {comment.updated_at !== comment.created_at ? " (edited)" : ""}
                  </span>
                </div>

                {isAuthor ? (
                  <form action={updateCommentAction} className="flex flex-col gap-2">
                    <input type="hidden" name="comment_id" value={comment.id} />
                    <input type="hidden" name="redirect_path" value={redirectPath} />
                    <Textarea name="body" defaultValue={comment.body} rows={2} required />
                    <div className="flex justify-end gap-2">
                      <Button type="submit" size="sm" variant="secondary">
                        Save
                      </Button>
                    </div>
                  </form>
                ) : (
                  <p className="whitespace-pre-wrap">{comment.body}</p>
                )}

                {canDeleteThis && (
                  <form action={deleteCommentAction} className="mt-2 flex justify-end">
                    <input type="hidden" name="comment_id" value={comment.id} />
                    <input type="hidden" name="redirect_path" value={redirectPath} />
                    <Button type="submit" size="sm" variant="ghost">
                      Delete
                    </Button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      )}

      <form action={createCommentAction} className="flex flex-col gap-2 border-t pt-4">
        <input type="hidden" name={column} value={parentId} />
        <input type="hidden" name="redirect_path" value={redirectPath} />
        <Textarea name="body" rows={3} placeholder="Write a comment…" required />
        <Button type="submit" variant="secondary" className="self-end">
          Add comment
        </Button>
      </form>
    </div>
  );
}
