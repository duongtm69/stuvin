import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TextInput,
  StyleSheet,
  useColorScheme,
  Pressable,
} from "react-native";
import { mobileApiClient } from "../services/api";
import { LoadingView } from "../components/LoadingView";
import { ErrorView } from "../components/ErrorView";
import {
  useCursorResource,
  useNativeScope,
} from "../services/use-cursor-resource";
import {
  createOperationId,
  executeIdempotentMutation,
} from "../services/idempotency";
import {
  type CommunityPostDetail,
  type CommunityComment,
} from "@stuvin/api-client";
import { StuvinIcon } from "../components/StuvinIcon";

export interface CustomerPostDetailScreenProps {
  postId: string;
  onBack?: (() => void) | undefined;
}
type PostWithComments = CommunityPostDetail & { comments: CommunityComment[] };

export function CustomerPostDetailScreen({
  postId,
  onBack,
}: CustomerPostDetailScreenProps) {
  const dark = useColorScheme() === "dark";
  const scope = `${useNativeScope()}:${postId}`;
  const { items, loading, error, refresh } =
    useCursorResource<PostWithComments>(
      useCallback(
        async (_cursor, signal) => {
          const [detail, comments] = await Promise.all([
            mobileApiClient.portal.communityPost(postId, { signal }),
            mobileApiClient.portal.communityComments(postId, { signal }),
          ]);
          if (!detail.data || !Array.isArray(comments.data))
            throw new Error("Phản hồi bài viết không hợp lệ.");
          return {
            items: [{ ...detail.data, comments: comments.data }],
            nextCursor: null,
          };
        },
        [postId],
      ),
      postId,
    );
  const post = items[0];
  const [draft, setDraft] = useState(""),
    [mutation, setMutation] = useState<{
      scope: string;
      pending: boolean;
      error: string | null;
    }>({ scope, pending: false, error: null });
  const busy = useRef(false),
    mutationController = useRef<AbortController | null>(null);
  const attempt = useRef<{ scope: string; text: string; key: string } | null>(
    null,
  );
  useEffect(() => {
    setDraft("");
    busy.current = false;
    attempt.current = null;
    setMutation({ scope, pending: false, error: null });
    return () => {
      mutationController.current?.abort();
    };
  }, [scope]);
  const pending = mutation.scope === scope && mutation.pending;
  const mutationError = mutation.scope === scope ? mutation.error : null;
  async function mutate(kind: "COMMENT" | "REACTION") {
    const text = draft.trim();
    if (
      !post ||
      busy.current ||
      (kind === "COMMENT" && (!text || text.length > 5000))
    )
      return;
    busy.current = true;
    const controller = new AbortController();
    mutationController.current = controller;
    setMutation({ scope, pending: true, error: null });
    try {
      if (kind === "COMMENT") {
        if (attempt.current?.scope !== scope || attempt.current.text !== text)
          attempt.current = {
            scope,
            text,
            key: createOperationId("community_comment"),
          };
        const operation = attempt.current;
        await executeIdempotentMutation(
          operation.key,
          (key) =>
            mobileApiClient.portal.addCommunityComment(postId, text, {
              idempotencyKey: key,
              signal: controller.signal,
            }),
          { maxRetries: 0 },
        );
        if (controller.signal.aborted) return;
        attempt.current = null;
        setDraft("");
      } else
        await mobileApiClient.portal.setCommunityReaction(
          postId,
          post.myReaction === "LIKE" ? null : "LIKE",
          { signal: controller.signal },
        );
      if (!controller.signal.aborted) await refresh();
    } catch (cause) {
      if (!controller.signal.aborted)
        setMutation({
          scope,
          pending: false,
          error:
            cause instanceof Error
              ? cause.message
              : "Không thể lưu thay đổi. Vui lòng thử lại.",
        });
    } finally {
      if (!controller.signal.aborted) {
        busy.current = false;
        setMutation((before) => ({ ...before, pending: false }));
      }
    }
  }
  if (loading && !post)
    return <LoadingView message="Đang tải chi tiết bài viết..." />;
  if (error || !post)
    return (
      <ErrorView error={error || "Không tìm thấy bài viết"} onRetry={refresh} />
    );
  const comments = post.comments.flatMap((comment) => [
    comment,
    ...comment.replies,
  ]);
  return (
    <FlatList
      style={[
        styles.container,
        { backgroundColor: dark ? "#0f172a" : "#f8fafc" },
      ]}
      contentContainerStyle={styles.content}
      data={comments}
      keyExtractor={(comment) => comment.id}
      ListHeaderComponent={
        <>
          {onBack ? (
            <Pressable
              onPress={onBack}
              style={styles.backButton}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.backText,
                  { color: dark ? "#818cf8" : "#4f46e5" },
                ]}
              >
                ← Quay lại
              </Text>
            </Pressable>
          ) : null}
          <View
            style={[
              styles.postCard,
              {
                backgroundColor: dark ? "#1e293b" : "#ffffff",
                borderColor: dark ? "#334155" : "#e2e8f0",
              },
            ]}
          >
            <Text
              style={[styles.title, { color: dark ? "#f8fafc" : "#0f172a" }]}
            >
              {post.title}
            </Text>
            <Text
              style={[styles.metaText, { color: dark ? "#94a3b8" : "#64748b" }]}
            >
              {post.publishedAt
                ? new Date(post.publishedAt).toLocaleString("vi-VN")
                : ""}
            </Text>
            <Text
              style={[styles.bodyText, { color: dark ? "#cbd5e1" : "#334155" }]}
            >
              {post.body}
            </Text>
            <Pressable
              onPress={() => mutate("REACTION")}
              disabled={pending}
              accessibilityRole="button"
              accessibilityLabel={
                post.myReaction === "LIKE"
                  ? "Bỏ thích bài viết"
                  : "Thích bài viết"
              }
              style={styles.reactionsBar}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <StuvinIcon
                  name="Heart"
                  size={16}
                  color={post.myReaction === "LIKE" ? "#e11d48" : dark ? "#94a3b8" : "#64748b"}
                  focused={post.myReaction === "LIKE"}
                />
                <Text
                  style={[
                    styles.reactionSummary,
                    {
                      color:
                        post.myReaction === "LIKE"
                          ? "#e11d48"
                          : dark
                            ? "#94a3b8"
                            : "#64748b",
                    },
                  ]}
                >
                  {post.reactionCount} lượt thích
                </Text>
              </View>
            </Pressable>
          </View>
          <Text
            style={[
              styles.sectionHeader,
              { color: dark ? "#f8fafc" : "#0f172a" },
            ]}
          >
            Bình luận ({post.commentCount})
          </Text>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={!pending}
            multiline
            maxLength={5000}
            accessibilityLabel="Nội dung bình luận"
            placeholder="Viết bình luận..."
            placeholderTextColor={dark ? "#94a3b8" : "#64748b"}
            style={[
              styles.commentCard,
              {
                color: dark ? "#f8fafc" : "#0f172a",
                backgroundColor: dark ? "#1e293b" : "#ffffff",
              },
            ]}
          />
          <Pressable
            disabled={pending || !draft.trim()}
            onPress={() => mutate("COMMENT")}
            accessibilityRole="button"
            style={styles.backButton}
          >
            <Text style={styles.backText}>
              {pending ? "Đang lưu…" : "Gửi bình luận"}
            </Text>
          </Pressable>
          {mutationError ? (
            <Text
              accessibilityRole="alert"
              style={{ color: "#b91c1c", marginBottom: 12 }}
            >
              {mutationError}
            </Text>
          ) : null}
        </>
      }
      ListEmptyComponent={
        <Text
          style={[styles.noComments, { color: dark ? "#94a3b8" : "#64748b" }]}
        >
          Chưa có bình luận nào.
        </Text>
      }
      renderItem={({ item: comment }) => (
        <View
          style={[
            styles.commentCard,
            {
              marginLeft: comment.parentCommentId ? 20 : 0,
              backgroundColor: dark ? "#1e293b" : "#ffffff",
              borderColor: dark ? "#334155" : "#e2e8f0",
            },
          ]}
        >
          <View style={styles.commentHeader}>
            <Text
              style={[
                styles.commentAuthor,
                { color: dark ? "#818cf8" : "#4f46e5" },
              ]}
            >
              {comment.authorName}
            </Text>
            <Text
              style={[
                styles.commentDate,
                { color: dark ? "#94a3b8" : "#64748b" },
              ]}
            >
              {new Date(comment.createdAt).toLocaleDateString("vi-VN")}
            </Text>
          </View>
          <Text
            style={[
              styles.commentBody,
              { color: dark ? "#e2e8f0" : "#334155" },
            ]}
          >
            {comment.body}
          </Text>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  backButton: {
    marginBottom: 12,
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
  },
  backText: {
    fontSize: 15,
    fontWeight: "600",
  },
  postCard: {
    padding: 18,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 6,
  },
  metaText: {
    fontSize: 12,
    marginBottom: 16,
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 24,
    marginBottom: 16,
  },
  reactionsBar: {
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    paddingTop: 10,
  },
  reactionSummary: {
    fontSize: 13,
    fontWeight: "600",
  },
  commentsSection: {
    marginBottom: 24,
  },
  sectionHeader: {
    fontSize: 17,
    fontWeight: "700",
    marginBottom: 12,
  },
  noComments: {
    fontSize: 14,
    fontStyle: "italic",
  },
  commentCard: {
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  commentHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  commentAuthor: {
    fontSize: 12,
    fontWeight: "700",
  },
  commentDate: {
    fontSize: 11,
  },
  commentBody: {
    fontSize: 14,
    lineHeight: 20,
  },
});
