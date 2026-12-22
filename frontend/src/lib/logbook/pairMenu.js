// The menu for a linked request's editors in the Logbook (RequestPair),
// as data in the shape of the Ledger's row menu (ledger/rowMenu.js), from
// its own item builders, so the pair editor menu (pairEditorMenu.js) shows
// it after the selection's items. It acts on that one pair. Plain
// functions, so they load under node.
//
// Actions: the Ledger's own types, which runPairAction runs:
//   { type: "messages" }                    the pair's Messages modal
//   { type: "new-launchpad" }, { type: "add-to-launchpad", id, name }
//   { type: "copy", what }                  "url", "curl", "request" or "response"
//   { type: "browser-view" }                the browser view URL
//   { type: "add-to-drawing", target }      the pair as a card
//   { type: "send-to-chef", target }        the request into a recipe
//   { type: "new-finding" }, { type: "new-test-case" },
//   { type: "link-finding", id, title } and the other link types
import { addToLaunchpadItem, curlCommand, linkMenu, newLaunchpadItem, pairURL } from "../ledger/rowMenu.js";
import { browserViewRefusal } from "../browserView.js";
import { documentTargetItem } from "../tools/documentTargets.js";

/**
 * A pair row in the Ledger's shape (trafficApi.js toRow) from a full read
 * (toDetails), or null before it arrives.
 */
export function pairOfDetails(id, details) {
  const request = details?.Request;
  if (!request) return null;
  const response = details.Response ?? {};
  return {
    ID: id,
    Number: request.Number,
    Scheme: request.Scheme,
    Method: request.Method,
    Host: request.Host,
    Path: request.Path,
    Status: response.Status,
    StatusCode: Number(response.StatusCode) || 0,
    ContentType: response.ContentType,
    Length: response.Length,
    Metadata: details.Metadata ?? {},
    RequestedAt: request.RequestedAt,
    RespondedAt: response.RespondedAt ?? null,
    Highlight: details.Highlight ?? null,
    Route: details.Route,
    ClientProtocol: details.ClientProtocol ?? "",
    OriginProtocol: details.OriginProtocol ?? "",
    Streamed: details.Streamed ?? null,
  };
}

/**
 * The menu for `pair`. `context`: { launchpads, findings, testCases (each
 * with the pair IDs it links as Requests), drawings, recipes (the tool
 * document collections' { items, openId }), chef (whether the app offers
 * CyberChef), messages (whether Open messages applies), records (false
 * inside a modal, where a new record's modal would queue behind it) }.
 */
export function pairMenuFor(
  pair,
  {
    launchpads = [],
    findings = [],
    testCases = [],
    drawings = null,
    recipes = null,
    chef = true,
    messages = false,
    records = true,
  } = {},
) {
  if (!pair) return [];
  const hasResponse = Number(pair.StatusCode) > 0;
  const viewOff = browserViewRefusal(pair);
  const link = (key, noun, type) =>
    linkMenu({
      key,
      noun,
      pairs: [pair],
      one: true,
      n: "1",
      partial: false,
      targets: type === "finding" ? findings : testCases,
      newType: `new-${type}`,
      linkType: `link-${type}`,
      unlinkType: `unlink-${type}`,
    });
  return [
    ...(messages ? [{ id: "messages", label: "Open messages", icon: "radio", action: { type: "messages" } }, "sep"] : []),
    {
      id: "launchpad",
      label: "Send to Launchpad",
      icon: "send",
      action: { type: "new-launchpad" },
      sub: [newLaunchpadItem(true, "1"), addToLaunchpadItem(launchpads)],
    },
    "sep",
    {
      id: "copy",
      label: "Copy",
      icon: "copy",
      sub: [
        { id: "c-url", label: "URL", action: { type: "copy", what: "url" } },
        { id: "c-curl", label: "As a cURL command", action: { type: "copy", what: "curl" } },
        { id: "c-req", label: "Request", action: { type: "copy", what: "request" } },
        {
          id: "c-res",
          label: "Response",
          ...(hasResponse ? {} : { disabled: true, hint: "No response yet" }),
          action: { type: "copy", what: "response" },
        },
      ],
    },
    {
      id: "browser-view",
      label: "Copy browser view URL",
      icon: "globe",
      ...(viewOff ? { disabled: true, hint: viewOff } : {}),
      action: { type: "browser-view" },
    },
    documentTargetItem({
      id: "drawing",
      label: "Add to Drawing",
      icon: "shapes",
      noun: "drawing",
      documents: drawings,
      action: { type: "add-to-drawing" },
    }),
    ...(chef
      ? [
          documentTargetItem({
            id: "chef",
            label: "Send to CyberChef",
            icon: "cooking-pot",
            noun: "recipe",
            documents: recipes,
            action: { type: "send-to-chef" },
            defaultTarget: "new",
          }),
        ]
      : []),
    ...(records
      ? [
          "sep",
          { id: "finding", label: "Finding", icon: "finding", ...link("f", "finding", "finding") },
          { id: "testcase", label: "Test case", icon: "testcase", ...link("t", "test case", "test-case") },
        ]
      : []),
  ];
}

/**
 * The text a Copy item puts on the clipboard, from the pair's full read.
 * `textFor(side, raw)` is what the pair's pane shows of a side, else `raw`.
 */
export function copyText(what, pair, details, textFor = (_side, raw) => raw) {
  if (what === "url") return pairURL(pair);
  if (what === "curl") return curlCommand(pair, details?.Request?.Raw ?? "");
  if (what === "request") return textFor("request", details?.Request?.Raw ?? "");
  if (what === "response") return textFor("response", details?.Response?.Raw ?? "");
  return "";
}
