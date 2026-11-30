import { useCallback, useEffect, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError, api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type { Photo } from "../types";
import { EditDialog } from "../components/EditDialog";
import { Header } from "../components/Header";
import { InfiniteCanvas } from "../components/InfiniteCanvas";
import { PhotoViewer } from "../components/PhotoViewer";
import { UploadModal } from "../components/UploadModal";

type Props = {
  scope: "all" | "mine";
};

export function GalleryPage({ scope }: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Photo | null>(null);
  const [editing, setEditing] = useState<Photo | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [cacheEpoch, setCacheEpoch] = useState(0);
  const [notice, setNotice] = useState("");

  const query = useInfiniteQuery({
    queryKey: ["photos", user?.id, scope],
    queryFn: ({ pageParam }) =>
      api.listPhotos({
        scope,
        cursor: pageParam as string | null,
        limit: 48,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: 10_000,
  });

  const photos = query.data?.pages.flatMap((page) => page.items) ?? [];

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Close upload modal if user switches away from My photos.
  useEffect(() => {
    if (scope !== "mine") {
      setUploadOpen(false);
    }
  }, [scope]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["photos"] });
  }, [queryClient]);

  const handleLoadMore = useCallback(() => {
    if (query.hasNextPage && !query.isFetchingNextPage) {
      void query.fetchNextPage();
    }
  }, [query]);

  const handleUploaded = () => {
    void refresh();
    setCacheEpoch((epoch) => epoch + 1);
    setUploadOpen(false);
    setNotice("Photos uploaded and added to your canvas.");
  };

  const handleDelete = async (photo: Photo) => {
    const result = await api.deletePhoto(photo.id);
    await refresh();
    setSelected(null);
    setNotice(
      result.pending
        ? "Photo hidden. Remaining files will be cleaned up shortly."
        : "Photo deleted.",
    );
  };

  const handleRestore = async (photo: Photo) => {
    try {
      const response = await api.restorePhoto(photo.id, photo.currentVersion);
      setSelected(response.photo);
      await refresh();
      setNotice("Restored from normalized original as a new version.");
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.status === 409) {
        await refresh();
        throw new Error("Photo was updated in another session. Close and reopen it.");
      }
      throw caught;
    }
  };

  return (
    <div className="canvas-app-shell">
      <Header />

      <InfiniteCanvas
        scope={scope}
        photos={photos}
        cacheEpoch={cacheEpoch}
        hasNextPage={Boolean(query.hasNextPage)}
        isFetchingNextPage={query.isFetchingNextPage}
        isLoading={query.isLoading}
        isError={query.isError}
        errorMessage={
          query.error instanceof ApiClientError ? query.error.message : undefined
        }
        onLoadMore={handleLoadMore}
        onRetry={() => void query.refetch()}
        onOpen={setSelected}
        onOpenUpload={scope === "mine" ? () => setUploadOpen(true) : undefined}
      />

      {scope === "mine" ? (
        <button
          type="button"
          className="upload-fab"
          onClick={() => setUploadOpen(true)}
          aria-label="Upload photos"
        >
          <span className="upload-fab-plus" aria-hidden="true">
            +
          </span>
          <span>Upload</span>
        </button>
      ) : null}

      {notice ? <div className="toast">{notice}</div> : null}

      {uploadOpen ? (
        <UploadModal onClose={() => setUploadOpen(false)} onUploaded={handleUploaded} />
      ) : null}

      {selected ? (
        <PhotoViewer
          photo={selected}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setEditing(selected);
            setSelected(null);
          }}
          onRestore={() => handleRestore(selected)}
          onDelete={() => handleDelete(selected)}
        />
      ) : null}

      {editing ? (
        <EditDialog
          photo={editing}
          onClose={() => setEditing(null)}
          onSaved={(photo) => {
            setSelected(photo);
            setEditing(null);
            void refresh();
            setNotice("Created a new version from the normalized original.");
          }}
        />
      ) : null}
    </div>
  );
}
