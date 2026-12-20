import { useEffect, useId, useRef, useState } from "react";
import { useMessages } from "@/lib/i18n/messages";
import { ingestPlaybookImageUrl, ingestPlaybookImages } from "@/lib/playbook/addPlaybookImages";
import {
  PLAYBOOK_IMAGE_MAX_MB,
  describeNewImages,
  playbookImagePrimaryLabel,
  removeImage,
} from "@/lib/playbook/images";
import { peekPlaybookImageBitmap } from "@/lib/playbook/playbookImageBitmaps";
import type { PlaybookImage } from "@/lib/playbook/types";
import { usePlaybookImageBitmaps } from "@/lib/playbook/usePlaybookImageBitmaps";

const ACCEPT = "image/png,image/jpeg,image/webp";

interface Props {
  images: PlaybookImage[];
  onImages: (images: PlaybookImage[]) => void;
  openId: string | null;
  onOpen: (id: string | null) => void;
  pendingPin: { x: number; y: number } | null;
  onCancelPin: () => void;
  error: string | null;
  onError: (message: string | null) => void;
}

function fillCopy(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

function withImageField(
  image: PlaybookImage,
  key: "title" | "description",
  value: string,
): PlaybookImage {
  if (value === "") {
    const next = { ...image };
    delete next[key];
    return next;
  }
  return { ...image, [key]: value };
}

export function PlaybookImages({
  images,
  onImages,
  openId,
  onOpen,
  pendingPin,
  onCancelPin,
  error,
  onError,
}: Props) {
  const messages = useMessages().playbook;
  const inputId = useId();
  const pickerTitleId = useId();
  const viewerTitleId = useId();
  const addTitleId = useId();
  const addDescriptionId = useId();
  const editTitleId = useId();
  const editDescriptionId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(false);
  const [addTitle, setAddTitle] = useState("");
  const [addDescription, setAddDescription] = useState("");
  const bitmaps = usePlaybookImageBitmaps(images.map((image) => image.id));
  const open = images.find((image) => image.id === openId) ?? null;
  const openSrc = open
    ? (bitmaps.get(open.id)?.src ?? peekPlaybookImageBitmap(open.id)?.src)
    : null;
  const openLabel = open ? playbookImagePrimaryLabel(open) : "";

  useEffect(() => {
    if (!pendingPin) return;
    urlRef.current?.focus();
  }, [pendingPin]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (open) {
        onOpen(null);
        return;
      }
      if (!pendingPin) return;
      setUrl("");
      setAddTitle("");
      setAddDescription("");
      onCancelPin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pendingPin, onOpen, onCancelPin]);

  const finishAdd = (
    result: { images: PlaybookImage[]; error: string | null },
    closePin: boolean,
  ) => {
    const next = describeNewImages(images, result.images, addDescription, addTitle);
    onImages(next);
    onError(result.error);
    const added = next[next.length - 1];
    if (added && added !== images[images.length - 1]) onOpen(added.id);
    if (closePin && pendingPin) {
      setUrl("");
      setAddTitle("");
      setAddDescription("");
      onCancelPin();
    }
  };

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setPending(true);
    const result = await ingestPlaybookImages(files, images, pendingPin ?? undefined);
    setPending(false);
    if (inputRef.current) inputRef.current.value = "";
    finishAdd(result, true);
  };

  const addUrl = async () => {
    if (url.trim() === "") return;
    setPending(true);
    const result = await ingestPlaybookImageUrl(url, images, pendingPin ?? undefined);
    setPending(false);
    finishAdd(result, result.images.length > images.length);
  };

  const cancelPin = () => {
    setUrl("");
    setAddTitle("");
    setAddDescription("");
    onCancelPin();
  };

  const remove = (id: string) => {
    onImages(removeImage(images, id));
    if (openId === id) onOpen(null);
  };

  const titleField = (
    id: string,
    value: string,
    onChange: (value: string) => void,
    disabled = false,
  ) => (
    <label className="playbook-field playbook-image-title" htmlFor={id}>
      {messages.photoTitle}
      <input
        id={id}
        type="text"
        aria-label={messages.photoTitle}
        value={value}
        placeholder={messages.photoTitlePlaceholder}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );

  const descriptionField = (
    id: string,
    value: string,
    onChange: (value: string) => void,
    disabled = false,
  ) => (
    <label className="playbook-field playbook-image-description" htmlFor={id}>
      {messages.photoDescription}
      <textarea
        id={id}
        aria-label={messages.photoDescription}
        value={value}
        placeholder={messages.photoDescriptionPlaceholder}
        disabled={disabled}
        rows={4}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );

  const addForm = (
    <div className="playbook-image-add">
      {titleField(addTitleId, addTitle, setAddTitle, pending)}
      {descriptionField(addDescriptionId, addDescription, setAddDescription, pending)}
      <p className="playbook-lead">{messages.photoDescriptionHint}</p>
      <div className="playbook-video-add">
        <label className="playbook-field" htmlFor={inputId}>
          {messages.images}
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            aria-label={messages.addPlaybookImage}
            disabled={pending}
            onChange={(event) => {
              void addFiles(Array.from(event.target.files ?? []));
            }}
          />
        </label>
        <span className="playbook-pin-add-slot" aria-hidden="true" />
      </div>
      {pendingPin ? (
        <form
          className="playbook-video-add"
          onSubmit={(event) => {
            event.preventDefault();
            void addUrl();
          }}
        >
          <label className="playbook-field">
            {messages.imageUrl}
            <input
              ref={urlRef}
              aria-label={messages.imageUrl}
              value={url}
              placeholder={messages.imageUrlPlaceholder}
              disabled={pending}
              onChange={(event) => {
                setUrl(event.target.value);
                if (error) onError(null);
              }}
            />
          </label>
          <button type="submit" disabled={pending || url.trim() === ""}>
            {pending ? messages.adding : messages.add}
          </button>
        </form>
      ) : null}
    </div>
  );

  return (
    <div className="playbook-videos">
      {pendingPin ? null : error ? <p className="error">{error}</p> : null}
      {images.length === 0 ? (
        <p className="playbook-lead">
          {fillCopy(messages.photoLead, { max: String(PLAYBOOK_IMAGE_MAX_MB) })}
        </p>
      ) : (
        <ul className="playbook-video-list">
          {images.map((image) => {
            const thumb = bitmaps.get(image.id) ?? peekPlaybookImageBitmap(image.id);
            const label = playbookImagePrimaryLabel(image);
            const title = image.title?.trim() ?? "";
            const caption = image.description?.trim() ?? "";
            return (
              <li key={image.id} className="playbook-video">
                <button
                  type="button"
                  className={
                    image.id === openId ? "playbook-video-open is-active" : "playbook-video-open"
                  }
                  aria-label={label}
                  onClick={() => onOpen(image.id)}
                >
                  <span className="playbook-video-thumb">
                    {thumb ? <img src={thumb.src} alt="" /> : null}
                  </span>
                  <span className="playbook-image-meta">
                    {title === "" ? (
                      <span
                        className={
                          caption === "" ? "playbook-image-name" : "playbook-image-caption"
                        }
                      >
                        {caption === "" ? image.name : caption}
                      </span>
                    ) : (
                      <span className="playbook-image-heading">{title}</span>
                    )}
                    {title !== "" && caption !== "" ? (
                      <span className="playbook-image-caption">{caption}</span>
                    ) : null}
                    {title === "" && caption !== "" ? (
                      <span className="playbook-image-name">{image.name}</span>
                    ) : null}
                  </span>
                </button>
                <button
                  type="button"
                  className="playbook-video-remove"
                  aria-label={fillCopy(messages.removePhoto, { name: label })}
                  onClick={() => remove(image.id)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {pendingPin ? (
        <div className="home-modal playbook-video-paste" onClick={cancelPin}>
          <div
            className="home-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby={pickerTitleId}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={pickerTitleId}>{messages.addPhoto}</h2>
            <p>{messages.addPhotoLead}</p>
            {addForm}
            {error ? <p className="error">{error}</p> : null}
            <div className="home-modal-actions">
              <button type="button" className="ghost" onClick={cancelPin}>
                {messages.cancel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {open ? (
        <div className="home-modal playbook-video-modal" onClick={() => onOpen(null)}>
          <div
            className="home-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby={viewerTitleId}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={viewerTitleId}>{openLabel}</h2>
            <div className="playbook-image-frame">
              {openSrc ? <img src={openSrc} alt={openLabel} /> : null}
            </div>
            {titleField(editTitleId, open.title ?? "", (value) => {
              onImages(
                images.map((image) =>
                  image.id === open.id ? withImageField(image, "title", value) : image,
                ),
              );
            })}
            {descriptionField(editDescriptionId, open.description ?? "", (value) => {
              onImages(
                images.map((image) =>
                  image.id === open.id ? withImageField(image, "description", value) : image,
                ),
              );
            })}
            {open.title?.trim() || open.description?.trim() ? (
              <p className="playbook-image-name">{open.name}</p>
            ) : null}
            <div className="home-modal-actions">
              <button type="button" className="ghost" onClick={() => remove(open.id)}>
                {messages.delete}
              </button>
              <button type="button" className="ghost" onClick={() => onOpen(null)}>
                {messages.close}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
