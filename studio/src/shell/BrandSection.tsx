import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Icon } from '~/components/ui';
import { useBrand } from '~/platform/brand';
import { planOf, useLicence, useEnterpriseNote } from '~/platform/license';

/** Settings > Branding: import the company's signed branding file (Enterprise). */
export function BrandSection() {
  const { brand, pending, importToken, clear } = useBrand();
  const enterprise = planOf(useLicence((s) => s.status)) === 'enterprise';
  const openNote = useEnterpriseNote((s) => s.open);
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  const onFile = async (f?: File) => {
    setError('');
    if (!f) return;
    try {
      const b = await importToken(await f.text(), enterprise);
      toast.success(enterprise ? `Branding applied: ${b.name}` : 'Branding saved. It applies once an Enterprise licence is active.');
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="rounded-xl border border-line">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Icon name="Palette" size={16} className={brand ? 'text-accent' : 'text-fg-subtle'} />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-fg">Branding</div>
          <div className="truncate text-2xs text-fg-subtle">
            {brand ? `${brand.name} · ${brand.org}${brand.builtIn ? ' · built into this version' : ''}`
              : pending ? `${pending.name} is saved; it applies on an Enterprise licence.`
                : "Your company's name, logo and colour in place of Devvy's. Enterprise."}
          </div>
        </div>
        {brand && <Badge tone="accent">Active</Badge>}
        {!brand?.builtIn && (enterprise
          ? <Button onClick={() => file.current?.click()}><Icon name="Upload" size={13} />{brand ? 'Replace' : 'Import branding file'}</Button>
          : <Button onClick={() => openNote({ feature: 'white-label' })}><Icon name="Building2" size={13} />Enterprise</Button>)}
        {(brand && !brand.builtIn) || pending ? <Button variant="danger" onClick={clear}>Remove</Button> : null}
        <input ref={file} type="file" accept=".brand,.txt,.token,text/plain" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {error && <div className="border-t border-line px-3 py-2 text-xs text-danger" role="alert">{error}</div>}
    </div>
  );
}
