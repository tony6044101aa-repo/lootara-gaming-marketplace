import { ImagePlus, UploadCloud, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

type DropzoneProps = {
  files: File[];
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  previewUrl?: string | null;
  title: string;
  hint?: string;
  className?: string;
  icon?: ReactNode;
};

function accepts(file: File, accept?: string): boolean {
  if (!accept) return true;
  return accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
    .some((token) => {
      if (token.endsWith("/*")) return file.type.startsWith(token.slice(0, -1));
      if (token.startsWith(".")) return file.name.toLowerCase().endsWith(token);
      return file.type === token;
    });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export function Dropzone({
  files,
  onFiles,
  accept,
  multiple = false,
  previewUrl,
  title,
  hint,
  className,
  icon,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const previews = useMemo(
    () =>
      files
        .filter((file) => file.type.startsWith("image/"))
        .map((file) => URL.createObjectURL(file)),
    [files],
  );

  useEffect(() => {
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [previews]);

  const imagePreview = previews[0] ?? previewUrl ?? null;
  const firstFile = files[0];
  const showFileList = multiple && files.length > 0;

  function pickFiles(incoming: FileList | File[] | null) {
    if (!incoming) return;
    const next = Array.from(incoming).filter((file) => accepts(file, accept));
    if (next.length === 0) return;
    onFiles(multiple ? [...files, ...next] : next.slice(0, 1));
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    pickFiles(event.dataTransfer.files);
  }

  function removeFile(index: number) {
    onFiles(files.filter((_, i) => i !== index));
  }

  return (
    <div className={className}>
      <div
        role="button"
        tabIndex={0}
        aria-label={title}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "relative flex min-h-36 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed p-4 text-center transition outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
          dragging
            ? "border-primary bg-primary/10 scale-[1.01]"
            : "border-border bg-surface/60 hover:border-primary/50 hover:bg-surface",
        )}
      >
        {imagePreview ? (
          <>
            <img
              src={imagePreview}
              alt=""
              className="absolute inset-0 size-full object-cover object-center"
            />
            {dragging ? (
              <div className="absolute inset-0 bg-background/70" aria-hidden="true" />
            ) : null}
          </>
        ) : null}

        {(!imagePreview || dragging) && (
          <div className="relative flex flex-col items-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-primary/15 text-primary">
              {icon ??
                (multiple ? <UploadCloud className="size-5" /> : <ImagePlus className="size-5" />)}
            </span>
            <p className="mt-3 text-sm font-semibold">{title}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {dragging
                ? "Solte aqui dentro"
                : (hint ?? "Arraste um arquivo ou clique para escolher")}
            </p>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(event) => {
            pickFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {showFileList && (
        <ul className="mt-2 space-y-1.5">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
              <span className="shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
              <button
                type="button"
                onClick={() => removeFile(index)}
                aria-label={`Remover ${file.name}`}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!multiple && firstFile && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 truncate font-medium">{firstFile.name}</span>
          <span className="shrink-0 text-muted-foreground">{formatSize(firstFile.size)}</span>
          <button
            type="button"
            onClick={() => onFiles([])}
            aria-label="Remover arquivo"
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
