/**
 * "Add a photo or video": a sheet from the bottom with Camera, Record video and Gallery (like Telegram and WhatsApp),
 * instead of going straight to the gallery. (A web app can't show the phone's recent photos itself; Gallery opens
 * the phone's own picker.)
 */
import { useEffect, useRef } from 'react';
import { useBackToClose } from '../lib/back';
import { Icon } from './Icon';

const VIDEO_TYPES = 'video/mp4,video/quicktime,video/webm';

export function AttachSheet({
  open,
  onClose,
  onFile,
  video = true,
  galleryLabel,
}: {
  open: boolean;
  onClose: () => void;
  onFile: (file: File | undefined) => void;
  /** Offer videos too (camera and gallery). */
  video?: boolean;
  /** Accessible name of the gallery picker. */
  galleryLabel: string;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const recorder = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const take = (el: HTMLInputElement | null) => {
    onClose();
    el?.click();
  };
  const got = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    onFile(f);
  };
  const options = [
    { label: 'Camera', icon: 'camera' as const, color: 'bg-brand-600', el: camera },
    ...(video ? [{ label: 'Record video', icon: 'play' as const, color: 'bg-red-600', el: recorder }] : []),
    { label: 'Gallery', icon: 'grid' as const, color: 'bg-gold-500', el: gallery },
  ];
  return (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={got} />
      {video && <input ref={recorder} type="file" accept="video/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={got} />}
      <input ref={gallery} type="file" accept={video ? `image/*,${VIDEO_TYPES}` : 'image/*'} className="sr-only" aria-label={galleryLabel} onChange={got} />
      {open && <Sheet onClose={onClose} options={options} take={take} />}
    </>
  );
}

function Sheet({
  onClose,
  options,
  take,
}: {
  onClose: () => void;
  options: { label: string; icon: 'camera' | 'play' | 'grid'; color: string; el: React.RefObject<HTMLInputElement> }[];
  take: (el: HTMLInputElement | null) => void;
}) {
  useBackToClose(true, onClose);
  // A real modal window, so it also opens above other windows.
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Add a photo or video"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-3xl bg-white p-0 pb-[env(safe-area-inset-bottom)] shadow-2xl backdrop:bg-black/40 sm:mx-auto sm:mb-6 sm:max-w-md sm:rounded-3xl"
    >
      <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-sand-200" />
      <div className="flex justify-around px-4 pb-6 pt-5">
        {options.map((o) => (
          <button key={o.label} type="button" onClick={() => take(o.el.current)} className="flex w-24 flex-col items-center gap-2 text-sm font-semibold text-gray-800">
            <span className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow ${o.color}`}>
              <Icon name={o.icon} className="h-6 w-6" />
            </span>
            {o.label}
          </button>
        ))}
      </div>
    </dialog>
  );
}
