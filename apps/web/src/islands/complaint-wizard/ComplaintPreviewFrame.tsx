import type { ComplaintPreviewResponse } from "../../types";

interface ComplaintPreviewFrameProps {
  previewData: ComplaintPreviewResponse | null;
  loadingPreview: boolean;
  iframeTitle: string;
  loadingMessage: string;
  loadingMinHeightClassName?: string;
  iframeHeightClassName?: string;
  fallbackMinHeightClassName?: string;
  fallbackMessage?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export default function ComplaintPreviewFrame({
  previewData,
  loadingPreview,
  iframeTitle,
  loadingMessage,
  loadingMinHeightClassName = "min-h-[340px]",
  iframeHeightClassName = "h-[480px] sm:h-[560px]",
  fallbackMinHeightClassName = "min-h-[180px]",
  fallbackMessage,
  retryLabel,
  onRetry,
}: ComplaintPreviewFrameProps) {
  if (loadingPreview) {
    return (
      <div
        className={`flex ${loadingMinHeightClassName} items-center justify-center rounded-2xl border border-border bg-bg-canvas p-6 text-sm text-text-secondary`}
      >
        {loadingMessage}
      </div>
    );
  }

  if (previewData) {
    return (
      <iframe
        title={iframeTitle}
        srcDoc={previewData.html_preview}
        sandbox=""
        className={`${iframeHeightClassName} w-full rounded-2xl border border-border bg-white shadow-inner`}
      />
    );
  }

  if (!fallbackMessage) {
    return null;
  }

  return (
    <div
      className={`flex ${fallbackMinHeightClassName} flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-bg-canvas p-6 text-center`}
    >
      <p className="m-0 text-sm text-text-secondary">{fallbackMessage}</p>
      {onRetry && retryLabel && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
