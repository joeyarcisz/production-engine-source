import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TreatmentDeck } from "../../components/admin/production/treatment/TreatmentDeck";
import { CoverSlide } from "../../components/admin/production/treatment/slides/CoverSlide";

test("normalized title fragments remain separate words in the composed cover", () => {
  const html = renderToStaticMarkup(createElement(TreatmentDeck, {
    treatment: { title: "Fictional studio launch", clientName: null, partnershipCredit: null, directorName: null, directorRole: null, tagline: null },
    slides: [{ slotKey: "cover", layoutType: "COVER", sortOrder: 0, enabled: true, kicker: null, heading: "Fictional studio launch", body: null, content: { titleTop: "Fictional", titleAccent: "Studio launch" }, backgroundImageUrl: null, backgroundCropPosition: null, overlayDirection: null }],
  }));
  const words = html.replace(/<[^>]*>/g, "");
  assert.match(words, /Fictional Studio launch/);
});

test("placing a photo on the cover changes dark copy and watermark to their image-safe variants", () => {
  const render = (backgroundImageUrl: string | null) => renderToStaticMarkup(createElement(CoverSlide, {
    slide: { slotKey: "cover", kicker: null, heading: "A product in use", body: "One clear demonstration.", content: { titleTop: "Studio film" }, backgroundImageUrl, backgroundCropPosition: null, overlayDirection: null },
    cornerLogoUrl: "/logo.png",
  }));
  const plain = render(null);
  const photo = render("/reference.jpg");
  assert.match(plain, /color:#1a1a1a/);
  assert.match(plain, /filter:brightness\(0\)/);
  assert.doesNotMatch(photo, /color:#1a1a1a|color:rgba\(0,0,0|filter:brightness\(0\)/);
  assert.match(photo, /linear-gradient\(to right/);
});
