import * as Menu from '@radix-ui/react-dropdown-menu';
import { OSS } from '~/platform/servers';
import { Icon, IconButton } from '~/components/ui';
import { openExternal } from '~/platform/host';
import { ENTERPRISE_URL } from '~/platform/hosted';
import { NEW_ISSUE_URL } from '~/platform/report';
import { hidesDevvy, shows } from '~/platform/edition';
import { useRequestTool } from './RequestTool';

const DOCS_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/guide/README.md';
const itemCls = 'relative flex h-7 cursor-default select-none items-center gap-2 rounded-md px-2 text-xs text-fg outline-none data-[highlighted]:bg-hover';

/** The header's Help menu: Request a tool first (we build it free), then the guide and support. */
export function HelpMenu() {
  const devvy = !hidesDevvy();
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><IconButton label="Help" icon="CircleHelp" /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} collisionPadding={8} className="z-[90] min-w-[220px] rounded-lg bg-raised p-1 shadow-pop">
          {shows('requestTool') && (
            <Menu.Item className={itemCls} onSelect={() => useRequestTool.getState().show()}>
              <Icon name="Lightbulb" size={13} className="text-accent" />Request a tool
              <span className="ml-auto text-2xs text-fg-subtle">{OSS ? 'on GitHub' : 'we build it free'}</span>
            </Menu.Item>
          )}
          {devvy && <Menu.Item className={itemCls} onSelect={() => void openExternal(DOCS_URL)}><Icon name="BookOpen" size={13} className="text-fg-subtle" />User guide</Menu.Item>}
          {devvy && <Menu.Item className={itemCls} onSelect={() => void openExternal(NEW_ISSUE_URL)}><Icon name="Bug" size={13} className="text-fg-subtle" />Report a problem</Menu.Item>}
          {devvy && ENTERPRISE_URL && (
            <>
              <Menu.Separator className="my-1 h-px bg-line" />
              <Menu.Item className={itemCls} onSelect={() => void openExternal(ENTERPRISE_URL)}><Icon name="Building2" size={13} className="text-fg-subtle" />Enterprise: talk to us</Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
