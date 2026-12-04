import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EXTRA_LIMITS, townName } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import { api } from '../lib/api';
import { useTownInfo } from '../lib/towns';
import { friendlyError, preparePhoto } from '../lib/util';
import { Landscape } from './Brand';
import { useCrop } from './Cropper';
import { Icon } from './Icon';
import { useToast } from './Toast';
import { Button, Modal, TextArea } from './ui';

/** The town's picture (the Akpafu hills drawing until the Super Admin adds one). */
export function TownPicture({ townId, className = '' }: { townId: string; className?: string }) {
  const { data } = useTownInfo();
  const url = data?.[townId]?.photoUrl;
  return url ? <img src={url} alt={`${townName(townId)}`} className={`h-full w-full object-cover ${className}`} /> : <Landscape />;
}

/** Town page top: picture, description and (Super Admin only) "Edit town". */
export function TownBanner({ townId }: { townId: string }) {
  const { role } = useMe();
  const { data } = useTownInfo();
  const [editing, setEditing] = useState(false);
  const info = data?.[townId];
  const superAdmin = role?.role === 'super_admin';
  return (
    <div className="-mt-1 space-y-2">
      <div className="relative h-36 overflow-hidden rounded-2xl bg-sand-100">
        <TownPicture townId={townId} />
        {superAdmin && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/60 px-3 py-1.5 text-xs font-bold text-white"
          >
            <Icon name="edit" className="h-4 w-4" /> Edit town
          </button>
        )}
      </div>
      {info?.about && <p className="whitespace-pre-wrap px-1 text-sm text-gray-800">{info.about}</p>}
      {superAdmin && <EditTown townId={townId} open={editing} onClose={() => setEditing(false)} />}
    </div>
  );
}

function EditTown({ townId, open, onClose }: { townId: string; open: boolean; onClose: () => void }) {
  const { data } = useTownInfo();
  const info = data?.[townId];
  const qc = useQueryClient();
  const toast = useToast();
  const crop = useCrop();
  const input = useRef<HTMLInputElement>(null);
  const [about, setAbout] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (json: { about?: string; photoUrl?: string | null }, done: string) => {
    setBusy(true);
    try {
      await api(`/admin/towns/${townId}`, { json });
      await qc.invalidateQueries({ queryKey: ['towns-info'] });
      toast(done);
      return true;
    } catch (e) {
      toast(friendlyError(e), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pickPhoto = async (picked: File | undefined) => {
    if (input.current) input.current.value = '';
    const file = picked && (await crop(picked, { shapes: ['wide', 'landscape', 'square'], title: 'Town picture' }));
    if (!file) return;
    setBusy(true);
    try {
      const blob = await preparePhoto(file, EXTRA_LIMITS.imageMaxPixels, EXTRA_LIMITS.imageMaxBytes);
      const res = await api<{ url: string }>('/uploads/image', { body: blob, contentType: blob.type });
      await save({ photoUrl: res.url }, `${townName(townId)} picture changed.`);
    } catch (e) {
      toast(friendlyError(e), 'error');
      setBusy(false);
    }
  };
  const text = about ?? info?.about ?? '';
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${townName(townId)}`}>
      <div className="space-y-3">
        <div className="h-32 overflow-hidden rounded-xl bg-sand-100">
          <TownPicture townId={townId} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button small variant="secondary" icon="camera" busy={busy} onClick={() => input.current?.click()}>
            Change picture
          </Button>
          {info?.photoUrl && (
            <Button small variant="ghost" disabled={busy} onClick={() => void save({ photoUrl: null }, 'Town picture removed.')}>
              Remove picture
            </Button>
          )}
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void pickPhoto(e.target.files?.[0])} aria-label="Choose town picture" />
        </div>
        <TextArea label="About the town" rows={5} maxLength={500} value={text} onChange={(e) => setAbout(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button small variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button small busy={busy} onClick={() => void save({ about: text }, 'Town page saved.').then((ok) => ok && onClose())}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}
