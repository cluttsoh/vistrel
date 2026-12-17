"use client";

import Link from "next/link";
import { useMemo, useState, useTransition, type ComponentProps } from "react";
import { PanelSimulator } from "@/components/panel-simulator";
import { Button, Card, Notice, Select } from "@/components/ui";
import { deletePlaylist, savePlaylist, submitPlaylistRequest, type PlaylistSlideInput } from "../actions";

export interface LibraryItem {
  id: string;
  title: string;
  kind: "image" | "video";
  url: string;
  durationMs: number | null;
  /** Your own graphic still waiting for approval (approving the playlist approves it). */
  pending?: boolean;
}

interface Props {
  slug: string;
  /** Null when a contributor starts a new playlist. */
  playlistId: string | null;
  initialName: string;
  initialSlides: PlaylistSlideInput[];
  /** Every graphic the slides may show (for names and previews). */
  library: LibraryItem[];
  /** The ones offered under "Add from your library"; defaults to library. */
  pickable?: LibraryItem[];
  sizes: { label: string; widthPx: number; heightPx: number }[];
  timeZone: string;
  /** edit = save straight to screens; propose = send to an editor for approval; view = read only. */
  mode: "edit" | "propose" | "view";
  /** When this person already sent changes that are still waiting. */
  pendingSince?: string | null;
  /** New playlists from contributors on multisite churches: which campus it's for. */
  campusChoices?: { id: string | null; label: string }[];
}

type Row = PlaylistSlideInput & { key: string };

let nextKey = 0;
const withKey = (s: PlaylistSlideInput): Row => ({ ...s, key: `k${nextKey++}` });

export function PlaylistEditor({
  slug,
  playlistId,
  initialName,
  initialSlides,
  library,
  pickable,
  sizes,
  timeZone,
  mode,
  pendingSince = null,
  campusChoices = [],
}: Props) {
  const canEdit = mode !== "view";
  const proposing = mode === "propose";
  const [note, setNote] = useState("");
  const [campus, setCampus] = useState<string>(campusChoices[0]?.id ?? "");
  const [sentAt, setSentAt] = useState<string | null>(pendingSince);
  const [name, setName] = useState(initialName);
  const [rows, setRows] = useState<Row[]>(() => initialSlides.map(withKey));
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  const [sizeIndex, setSizeIndex] = useState(0);
  const [dragKey, setDragKey] = useState<string | null>(null);

  const byId = useMemo(() => new Map(library.map((m) => [m.id, m])), [library]);
  const total = rows.reduce((sum, r) => sum + r.durationSeconds, 0);

  const update = (fn: (rows: Row[]) => Row[]) => {
    setRows(fn);
    setDirty(true);
    setStatus(null);
  };

  const add = (m: LibraryItem) =>
    update((r) => [
      ...r,
      withKey({
        mediaId: m.id,
        // Videos default to their own length, pictures to 10 seconds.
        durationSeconds: m.kind === "video" && m.durationMs ? Math.max(1, Math.round(m.durationMs / 1000)) : 10,
        transition: "fade",
      }),
    ]);

  const move = (from: number, to: number) =>
    update((r) => {
      if (to < 0 || to >= r.length) return r;
      const copy = [...r];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      return copy;
    });

  const preview = useMemo(
    () => ({
      id: playlistId ?? "new",
      name,
      slides: rows
        .map((r) => {
          const m = byId.get(r.mediaId);
          return m ? { url: m.url, kind: m.kind, durationSeconds: r.durationSeconds, transition: r.transition } : null;
        })
        .filter((s): s is NonNullable<typeof s> => s !== null),
    }),
    [rows, byId, playlistId, name],
  );
  const size = sizes[sizeIndex];

  const send = () =>
    startSaving(async () => {
      const res = await submitPlaylistRequest({
        slug,
        playlistId,
        name,
        slides: rows.map(({ mediaId, durationSeconds, transition }) => ({ mediaId, durationSeconds, transition })),
        campusId: campus || null,
        note,
      });
      if (res.error) setStatus({ tone: "error", text: res.error });
      else {
        setDirty(false);
        setSentAt(res.sentAt ?? new Date().toISOString());
        setStatus({ tone: "info", text: "Sent. An editor will review it; you'll see the answer under Approvals." });
      }
    });

  const save = () =>
    startSaving(async () => {
      if (!playlistId) return;
      const res = await savePlaylist(
        slug,
        playlistId,
        name,
        rows.map(({ mediaId, durationSeconds, transition }) => ({ mediaId, durationSeconds, transition })),
      );
      if (res.error) setStatus({ tone: "error", text: res.error });
      else {
        setDirty(false);
        setStatus({ tone: "info", text: "Saved. Screens using this playlist update within a minute." });
      }
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-4">
        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-48 flex-1 text-sm">
              <span className="mb-1 block font-medium text-silver">Playlist name</span>
              <input
                value={name}
                disabled={!canEdit}
                onChange={(e) => {
                  setName(e.target.value);
                  setDirty(true);
                }}
                className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 font-semibold focus:border-cloud focus:outline-none"
              />
            </label>
            {mode === "edit" && (
              <Button onClick={save} disabled={saving || !dirty}>
                {saving ? "Saving…" : dirty ? "Save playlist" : "Saved"}
              </Button>
            )}
            {proposing && (
              <Button onClick={send} disabled={saving || (!dirty && Boolean(playlistId)) || rows.length === 0}>
                {saving ? "Sending…" : "Send for approval"}
              </Button>
            )}
          </div>
          {proposing && campusChoices.length > 1 && (
            <div className="mt-3 max-w-xs">
              <Select label="For" value={campus} onChange={(e) => setCampus(e.target.value)}>
                {campusChoices.map((c) => <option key={c.id ?? "shared"} value={c.id ?? ""}>{c.label}</option>)}
              </Select>
            </div>
          )}
          {proposing && (
            <label className="mt-3 block text-sm">
              <span className="mb-1 block font-medium text-silver">Note for the editor (optional)</span>
              <input
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="For the Christmas Eve services"
                className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
              />
            </label>
          )}
          {proposing && sentAt && !status && (
            <p className="mt-3 text-xs text-amber-300">
              Your changes are waiting for approval. Sending again replaces them.
            </p>
          )}
          <p className="mt-3 text-xs text-muted">
            {rows.length} slide{rows.length === 1 ? "" : "s"} · loops every {total} seconds
          </p>
          {status && (
            <div className="mt-3">
              <Notice tone={status.tone}>{status.text}</Notice>
            </div>
          )}
        </Card>

        <Card className="p-0">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-muted">No slides yet. Pick graphics from your library below.</p>
          ) : (
            <ol className="divide-y divide-line">
              {rows.map((r, i) => {
                const m = byId.get(r.mediaId);
                return (
                  <li
                    key={r.key}
                    draggable={canEdit}
                    onDragStart={() => setDragKey(r.key)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      const from = rows.findIndex((x) => x.key === dragKey);
                      if (from >= 0) move(from, i);
                      setDragKey(null);
                    }}
                    className={`flex flex-wrap items-center gap-3 p-3 ${dragKey === r.key ? "opacity-50" : ""}`}
                  >
                    <span className="w-6 text-center text-xs text-muted">{i + 1}</span>
                    <div className="h-16 w-9 shrink-0 overflow-hidden rounded bg-black">
                      {m?.kind === "image" && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.url} alt="" className="h-full w-full object-cover" />
                      )}
                      {m?.kind === "video" && <video src={m.url} className="h-full w-full object-cover" muted preload="metadata" />}
                    </div>
                    <span className="min-w-24 flex-1 truncate text-sm font-medium">{m?.title ?? "Missing graphic"}</span>
                    <label className="flex items-center gap-2 text-xs text-muted">
                      Stays up
                      <input
                        type="number"
                        min={1}
                        max={86400}
                        value={r.durationSeconds}
                        disabled={!canEdit}
                        onChange={(e) =>
                          update((rs) =>
                            rs.map((x) =>
                              x.key === r.key ? { ...x, durationSeconds: Math.max(1, Math.min(86400, Number(e.target.value) || 1)) } : x,
                            ),
                          )
                        }
                        className="min-h-10 w-20 rounded-md border border-line bg-midnight px-2 text-sm text-snow focus:border-cloud focus:outline-none"
                      />
                      sec
                    </label>
                    <label className="sr-only" htmlFor={`t-${r.key}`}>Transition</label>
                    <select
                      id={`t-${r.key}`}
                      value={r.transition}
                      disabled={!canEdit}
                      onChange={(e) =>
                        update((rs) => rs.map((x) => (x.key === r.key ? { ...x, transition: e.target.value as "cut" | "fade" } : x)))
                      }
                      className="min-h-10 rounded-md border border-line bg-midnight px-2 text-sm text-snow focus:border-cloud focus:outline-none"
                    >
                      <option value="fade">Fade in</option>
                      <option value="cut">Cut</option>
                    </select>
                    {canEdit && (
                      <div className="flex gap-1">
                        <IconButton label="Move up" onClick={() => move(i, i - 1)} disabled={i === 0}>↑</IconButton>
                        <IconButton label="Move down" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1}>↓</IconButton>
                        <IconButton label="Remove" onClick={() => update((rs) => rs.filter((x) => x.key !== r.key))}>×</IconButton>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>

        {canEdit && (
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Add from your library</h2>
              <Link href={`/o/${slug}/library`} className="text-sm text-cloud hover:underline">Upload more</Link>
            </div>
            {(pickable ?? library).length === 0 ? (
              <p className="text-sm text-muted">Your library is empty. Upload graphics first.</p>
            ) : (
              <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {(pickable ?? library).map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => add(m)}
                      title={`Add ${m.title}`}
                      className="group relative block aspect-[9/16] w-full overflow-hidden rounded-md bg-black ring-1 ring-line hover:ring-cloud focus:outline-none focus-visible:ring-2 focus-visible:ring-cloud"
                    >
                      {m.kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.url} alt={m.title} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <video src={m.url} className="h-full w-full object-cover" muted preload="metadata" />
                      )}
                      {m.pending && (
                        <span className="absolute inset-x-0 top-0 bg-amber-400/90 px-1 py-0.5 text-[9px] font-semibold text-night">
                          Waiting
                        </span>
                      )}
                      <span className="absolute inset-x-0 bottom-0 bg-black/70 px-1 py-0.5 text-[10px] font-semibold text-white opacity-0 group-hover:opacity-100">
                        + Add
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">Preview</h2>
        {sizes.length > 1 && (
          <Select label="On screen" value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
            {sizes.map((s, i) => (
              <option key={`${s.label}-${i}`} value={i}>
                {s.label}
              </option>
            ))}
          </Select>
        )}
        <PanelSimulator widthPx={size.widthPx} heightPx={size.heightPx} timeZone={timeZone} playlist={preview} className="max-w-[260px]" />
        {mode === "edit" && playlistId && (
          <form action={deletePlaylist} className="pt-4">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={playlistId ?? ""} />
            <button
              className="text-xs font-medium text-red-300 hover:text-red-200"
              onClick={(e) => {
                if (!window.confirm("Delete this playlist? Any plans that use it are removed too.")) e.preventDefault();
              }}
            >
              Delete playlist
            </button>
          </form>
        )}
      </aside>
    </div>
  );
}

function IconButton({ label, children, ...props }: { label: string; children: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex h-10 w-10 items-center justify-center rounded-md border border-line text-silver hover:border-cloud disabled:opacity-30"
      {...props}
    >
      {children}
    </button>
  );
}
