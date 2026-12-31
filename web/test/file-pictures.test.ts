import { describe, expect, it } from "vitest";
import { filePicture } from "../../packages/react/src/pictures";

const SITE = "https://files.example.org";

describe("a link that is a picture of the host's file site", () => {
  it.each([
    [SITE + "/a/b.png", "a/b.png", "b.png"],
    [SITE + "/a/b%20c.JPG?v=1#x", "a/b%20c.JPG", "b c.JPG"],
    [SITE + "/a/../b.webp", "b.webp", "b.webp"],
    [SITE + "/a%2Fb/%ff.gif", "a%2Fb/%ff.gif", "%ff.gif"],
  ])("%s", (href, path, name) => {
    expect(filePicture(href, SITE + "/")).toMatchObject({ name, file: { path, href } });
  });

  it.each([
    "http://files.example.org/a.png",
    "https://files.example.org:8443/a.png",
    "https://files.example.org.evil.org/a.png",
    "https://evil.org/files.example.org/a.png",
    "https://user@files.example.org/a.png",
    SITE + "/a.heic",
    SITE + "/a.svg",
    SITE + "/a.png/",
    SITE + "/a?x=.png",
    "nothing",
  ])("not %s", (href) => expect(filePicture(href, SITE)).toBeUndefined());
});
