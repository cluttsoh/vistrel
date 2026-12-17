// Shapes of the storage paths the app itself creates (see the uploaders).
// Pure functions so they can be unit tested.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A library file: `<org>/<uuid>.<ext>`, as written by the uploader, editor and Canva import. */
export function isLibraryFilePath(path: unknown, orgId: string): path is string {
  return typeof path === "string" && new RegExp(`^${esc(orgId)}/${UUID}\\.(jpg|jpeg|png|webp|gif|mp4)$`, "i").test(path);
}

/** Anything a browser or server just uploaded for a save that may still fail. */
export function isFreshUploadPath(path: unknown, orgId: string): path is string {
  if (typeof path !== "string") return false;
  if (isLibraryFilePath(path, orgId)) return true;
  const o = esc(orgId);
  return [
    new RegExp(`^${o}/canva-tmp/${UUID}\\.png$`, "i"),
    new RegExp(`^${o}/brand/${UUID}\\.png$`, "i"),
    new RegExp(`^${o}/emergency/${UUID}/[0-9a-z_-]{1,40}\\.jpg$`, "i"),
  ].some((re) => re.test(path));
}
