import { describe, expect, it } from "vitest";
import { isFreshUploadPath, isLibraryFilePath } from "./paths";

const ORG = "11111111-2222-3333-4444-555555555555";
const ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("storage path shapes", () => {
  it("accepts the files the uploaders create", () => {
    expect(isLibraryFilePath(`${ORG}/${ID}.jpg`, ORG)).toBe(true);
    expect(isLibraryFilePath(`${ORG}/${ID}.mp4`, ORG)).toBe(true);
    expect(isFreshUploadPath(`${ORG}/canva-tmp/${ID}.png`, ORG)).toBe(true);
    expect(isFreshUploadPath(`${ORG}/brand/${ID}.png`, ORG)).toBe(true);
    expect(isFreshUploadPath(`${ORG}/emergency/${ID}/1080x1920.jpg`, ORG)).toBe(true);
  });

  it("never treats other files as throwaway uploads", () => {
    expect(isFreshUploadPath(`${ORG}/widgets/abc.html`, ORG)).toBe(false);
    expect(isFreshUploadPath(`${ORG}/screenshots/${ID}/${ID}.jpg`, ORG)).toBe(false);
    expect(isFreshUploadPath(`${ORG}/../other/${ID}.jpg`, ORG)).toBe(false);
    expect(isFreshUploadPath(`99999999-2222-3333-4444-555555555555/${ID}.jpg`, ORG)).toBe(false);
    expect(isLibraryFilePath(`${ORG}/brand/${ID}.png`, ORG)).toBe(false);
    expect(isLibraryFilePath(`${ORG}/${ID}.html`, ORG)).toBe(false);
  });
});
