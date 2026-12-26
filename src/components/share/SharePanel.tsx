import { useSignal } from "@preact/signals";
import { useEffect, useId, useState } from "preact/hooks";
import { fitsInLink, shareUrl } from "../../state/share";

interface Props {
  /** What is being shared, for the labels ("Teen with tihai"). */
  title: string;
  /** The `#share=…` hash. */
  hash: string;
  onClose: () => void;
}

/** The app's own address, without any hash: where a shared link should open. */
function appBase(): string {
  return window.location.href.replace(/#.*$/, "");
}

/**
 * A QR code as SVG paths: dark modules on a light square, so phones read it in either theme. The
 * encoder loads only when a share panel opens, keeping it out of the app's first download (the
 * service worker still caches it for offline use).
 */
function QrCode({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState<{ d: string; size: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    // A new link: never leave the previous link's code showing beside it.
    setSvg(null);
    setFailed(false);
    import("uqr")
      .then(({ encode }) => {
        if (!live) return;
        const qr = encode(text, { ecc: "M", border: 2 });
        let d = "";
        qr.data.forEach((row, y) =>
          row.forEach((dark, x) => {
            if (dark) d += `M${x} ${y}h1v1h-1z`;
          }),
        );
        setSvg({ d, size: qr.size });
      })
      .catch(() => {
        // The encoder didn't load (offline before it was cached) or the link is too long for a
        // QR code: the link itself still works.
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [text]);
  if (failed)
    return (
      <p class="note">
        No QR code for this one. Copy or send the link instead.
      </p>
    );
  if (!svg)
    return <div class="share__qr share__qr--loading" aria-hidden="true" />;
  return (
    <svg
      class="share__qr"
      viewBox={`0 0 ${svg.size} ${svg.size}`}
      role="img"
      aria-label={label}
      shape-rendering="crispEdges"
    >
      <rect width={svg.size} height={svg.size} fill="#fff" />
      <path d={svg.d} fill="#000" />
    </svg>
  );
}

/**
 * Shares a theka or preset: a link (to copy or send) and a QR code to scan from another phone.
 * The link carries everything in its hash, so nothing is uploaded anywhere.
 */
export function SharePanel({ title, hash, onClose }: Props) {
  const id = useId();
  const status = useSignal("");
  const url = shareUrl(appBase(), hash);
  const canShare = typeof navigator.share === "function";
  // A changed link (a preset overwritten while its panel is open) hasn't been copied yet.
  useEffect(() => {
    status.value = "";
  }, [url]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      status.value = "Link copied.";
    } catch {
      status.value =
        "Copying was blocked. Select the link and copy it yourself.";
    }
  };
  const send = async () => {
    try {
      await navigator.share({ title: `SurSangat: ${title}`, url });
    } catch (e) {
      // Closing the share sheet is not an error.
      if (!(e instanceof DOMException && e.name === "AbortError"))
        status.value = "Sharing did not work. Copy the link instead.";
    }
  };

  return (
    <div class="share" role="group" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`} class="share__title">
        Share “{title}”
      </p>
      {fitsInLink(hash) ? (
        <>
          <QrCode text={url} label={`QR code for the link to ${title}`} />
          <label for={`${id}-link`} class="slider__label">
            Link
          </label>
          <input
            id={`${id}-link`}
            class="share__link"
            type="text"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div class="actions">
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => void copy()}
            >
              Copy link
            </button>
            {canShare && (
              <button type="button" class="btn" onClick={() => void send()}>
                Share…
              </button>
            )}
            <button type="button" class="btn" onClick={onClose}>
              Done
            </button>
          </div>
          <p class="note">
            Whoever opens the link is asked before anything is added. The link
            holds everything itself; nothing is uploaded.
          </p>
        </>
      ) : (
        <>
          <p class="note note--error">
            This is too long to share by link. A backup file (in Settings)
            carries it instead.
          </p>
          <div class="actions">
            <button type="button" class="btn" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
      <p class="note" role="status">
        {status.value}
      </p>
    </div>
  );
}
