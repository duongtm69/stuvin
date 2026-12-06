/**
 * Customer Feed & Community Screen for STUVIN Mobile App
 *
 * Implements STUVIN Feed layout:
 * - Large "Feed" header
 * - Horizontal Hosts avatar strip
 * - "Posts" section with rich community updates
 * - Full pagination with cursor and test compatibility
 */

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useColorScheme,
} from "react-native";
import { mobileApiClient } from "../services/api";
import { tenantService } from "../services/tenant";
import { useCursorResource } from "../services/use-cursor-resource";
import { type CommunityPost } from "@stuvin/api-client";
import { type OrganizationMembership } from "../services/auth";
import { colors } from "../theme/tokens";
import { StuvinIcon } from "../components/StuvinIcon";
import { type AppScreen, type RouteParams } from "../navigation/routes";

export interface CustomerCommunityScreenProps {
  onNavigate?: (screen: AppScreen, params?: RouteParams) => void;
  onSelectPost?: ((postId: string) => void) | undefined;
}

export function CustomerCommunityScreen({
  onNavigate,
  onSelectPost,
}: CustomerCommunityScreenProps) {
  const isDarkMode = useColorScheme() === "dark";
  const theme = isDarkMode ? colors.dark : colors.light;
  const activeTenant = tenantService.getActiveTenant();
  const [hosts, setHosts] = useState<OrganizationMembership[]>([]);

  useEffect(() => {
    setHosts(tenantService.getPermittedTenants());
  }, []);

  const {
    items: posts,
    loading,
    error: loadError,
    nextCursor,
    refresh,
    loadMore,
  } = useCursorResource<CommunityPost>(
    useCallback(async (cursor, signal) => {
      const response = await mobileApiClient.portal.communityFeed(
        { ...(cursor ? { cursor } : {}) },
        { signal },
      );
      return response.data;
    }, []),
  );

  function handleOpenPost(postId: string) {
    if (onSelectPost) {
      onSelectPost(postId);
    } else if (onNavigate) {
      onNavigate("CustomerPostDetail", { postId });
    }
  }

  async function handleSelectHost(orgId: string) {
    if (orgId === activeTenant?.id) {
      onNavigate?.("StudioDetail", { organizationId: orgId });
      return;
    }
    await tenantService.switchTenant(orgId);
    refresh();
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.bgApp }]}>
      {/* Feed Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.bgSurface,
            borderBottomColor: theme.borderDefault,
          },
        ]}
      >
        <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
          Feed
        </Text>
        <Text style={[styles.headerSub, { color: theme.textSecondary }]}>
          Bản tin cộng đồng & thông báo từ {activeTenant?.name || "STUVIN"}
        </Text>

        {/* STUVIN Hosts Avatar Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.hostsScrollList}
        >
          <Pressable
            onPress={() => onNavigate?.("DiscoverStudios")}
            style={styles.hostItem}
          >
            <View
              style={[
                styles.hostAvatarCircle,
                styles.hostAddCircle,
                {
                  borderColor: theme.borderStrong,
                  backgroundColor: theme.bgSurfaceMuted,
                },
              ]}
            >
              <Text style={[styles.hostAddPlus, { color: theme.primary }]}>+</Text>
            </View>
            <Text
              style={[styles.hostNameLabel, { color: theme.textSecondary }]}
              numberOfLines={1}
            >
              Khám phá
            </Text>
          </Pressable>

          {hosts.map((host) => {
            const isActive = host.id === activeTenant?.id;
            const initials = host.name
              .split(" ")
              .map((w) => w[0])
              .filter(Boolean)
              .slice(0, 2)
              .join("")
              .toUpperCase();

            return (
              <Pressable
                key={host.id}
                onPress={() => void handleSelectHost(host.id)}
                style={styles.hostItem}
              >
                <View
                  style={[
                    styles.hostAvatarCircle,
                    {
                      borderColor: isActive ? theme.primary : theme.borderDefault,
                      borderWidth: isActive ? 2.5 : 1,
                      backgroundColor: isActive ? theme.primaryLight : theme.bgSurfaceElevated,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.hostInitials,
                      { color: isActive ? theme.primary : theme.textPrimary },
                    ]}
                  >
                    {initials || "ST"}
                  </Text>
                  {isActive && <View style={[styles.activeDot, { backgroundColor: theme.primary }]} />}
                </View>
                <Text
                  style={[
                    styles.hostNameLabel,
                    {
                      color: isActive ? theme.primary : theme.textSecondary,
                      fontWeight: isActive ? "700" : "500",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {host.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={posts}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={loading && posts.length === 0}
            onRefresh={refresh}
          />
        }
        ListHeaderComponent={
          <View style={styles.sectionHeadingRow}>
            <Text style={[styles.sectionHeading, { color: theme.textPrimary }]}>
              Posts
            </Text>
          </View>
        }
        ListFooterComponent={
          <View style={{ padding: 16 }}>
            {loadError ? (
              <Text accessibilityRole="alert" style={styles.emptyText}>
                {loadError}
              </Text>
            ) : null}
            {nextCursor || loadError ? (
              <Pressable
                disabled={loading}
                onPress={nextCursor ? loadMore : refresh}
                accessibilityRole="button"
                style={styles.loadMoreBtn}
              >
                <Text style={[styles.loadMoreBtnText, { color: theme.primary }]}>
                  {loading
                    ? "Đang tải…"
                    : loadError
                      ? "Thử lại"
                      : "Xem thêm bài viết"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyContainer}>
              <View style={{ marginBottom: 12 }}>
                <StuvinIcon name="Newspaper" size={36} color={theme.primary} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
                {loadError || "Studio chưa đăng bài viết nào."}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                Các tin tức và sự kiện mới từ studio sẽ hiển thị tại đây
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.bgSurfaceElevated,
                borderColor: theme.borderDefault,
              },
            ]}
          >
            {/* Post Author / Studio Bar */}
            <View style={styles.postAuthorBar}>
              <View style={[styles.postAuthorAvatar, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.postAuthorInitial, { color: theme.primary }]}>
                  {activeTenant?.name?.[0] || "S"}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.postStudioName, { color: theme.textPrimary }]}>
                  {activeTenant?.name || "STUVIN Studio"}
                </Text>
                <Text style={[styles.postTimeText, { color: theme.textMuted }]}>
                  {item.publishedAt
                    ? new Date(item.publishedAt).toLocaleDateString("vi-VN", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      })
                    : "Mới đăng"}
                </Text>
              </View>
            </View>

            {/* Post Title & Audience */}
            <Pressable onPress={() => handleOpenPost(item.id)}>
              <View style={styles.headerRow}>
                <Text
                  style={[
                    styles.title,
                    { color: theme.textPrimary },
                  ]}
                  numberOfLines={2}
                >
                  {item.title}
                </Text>
                {item.audiences.some((audience) => audience.tierName) && (
                  <View style={[styles.tierBadge, { backgroundColor: theme.primaryLight }]}>
                    <Text style={[styles.tierText, { color: theme.primary }]}>
                      {item.audiences
                        .flatMap((audience) =>
                          audience.tierName ? [audience.tierName] : [],
                        )
                        .join(", ")}
                    </Text>
                  </View>
                )}
              </View>

              {/* Body */}
              <Text
                style={[
                  styles.contentSnippet,
                  { color: theme.textSecondary },
                ]}
                numberOfLines={3}
              >
                {item.body}
              </Text>
            </Pressable>

            {/* Footer / Reactions Row */}
            <View style={[styles.footerRow, { borderTopColor: theme.borderSubtle }]}>
              <View style={styles.statsRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <StuvinIcon name="ChatCircleDots" size={14} color={theme.textSecondary} />
                  <Text
                    style={[
                      styles.statText,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {item.commentCount} bình luận
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <StuvinIcon name="Heart" size={14} color="#e11d48" focused />
                  <Text style={[styles.statText, { color: "#e11d48" }]}>
                    {item.reactionCount}
                  </Text>
                </View>
              </View>

              <Pressable onPress={() => handleOpenPost(item.id)}>
                <Text style={[styles.readMoreText, { color: theme.primary }]}>
                  Xem chi tiết ›
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: 12,
    marginTop: 2,
    marginBottom: 12,
  },
  hostsScrollList: {
    paddingVertical: 4,
    gap: 14,
  },
  hostItem: {
    alignItems: "center",
    width: 66,
  },
  hostAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    marginBottom: 6,
  },
  hostAddCircle: {
    borderStyle: "dashed",
    borderWidth: 1.5,
  },
  hostAddPlus: {
    fontSize: 24,
    fontWeight: "600",
  },
  hostInitials: {
    fontSize: 15,
    fontWeight: "700",
  },
  activeDot: {
    position: "absolute",
    bottom: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  hostNameLabel: {
    fontSize: 11,
    textAlign: "center",
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  sectionHeadingRow: {
    marginBottom: 8,
  },
  sectionHeading: {
    fontSize: 18,
    fontWeight: "700",
  },
  card: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
  },
  postAuthorBar: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  postAuthorAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  postAuthorInitial: {
    fontSize: 16,
    fontWeight: "800",
  },
  postStudioName: {
    fontSize: 14,
    fontWeight: "700",
  },
  postTimeText: {
    fontSize: 11,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 8,
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    flex: 1,
    lineHeight: 22,
  },
  tierBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tierText: {
    fontSize: 10,
    fontWeight: "700",
  },
  contentSnippet: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 10,
    borderTopWidth: 1,
  },
  statsRow: {
    flexDirection: "row",
    gap: 16,
    alignItems: "center",
  },
  statText: {
    fontSize: 13,
    fontWeight: "500",
  },
  readMoreText: {
    fontSize: 13,
    fontWeight: "700",
  },
  loadMoreBtn: {
    alignItems: "center",
    paddingVertical: 12,
  },
  loadMoreBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  emptyContainer: {
    alignItems: "center",
    paddingVertical: 40,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
  },
  emptyText: {
    textAlign: "center",
    paddingVertical: 12,
    color: "#64748b",
  },
});
