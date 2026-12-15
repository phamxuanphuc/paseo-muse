import { Settings } from './client/settings';
import type { PluginClientContext, PluginSidebarItemProps } from '@getpaseo/plugin/client';
import { SidebarRow } from '@getpaseo/plugin/client/ui';
import { Accounts } from './client/accounts';

const title = 'Tài khoản Muse';

function Sidebar({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Users"
      active={currentScreen?.screenId === 'accounts'}
      onPress={() => openScreen({ screenId: 'accounts' })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const settings = client.addSettingsScreen({ id: 'mcp', title: 'MCP', icon: 'Plug', Component: Settings });
  const screen = client.addScreen({ id: 'accounts', title, Component: Accounts });
  const item = client.addSidebarHeaderItem({ id: 'accounts', title: 'Accounts (Muse)', Component: Sidebar });
  const action = client.addAction({
    id: 'open',
    title,
    icon: 'Users',
    context: 'global',
    run: ({ openScreen }) => openScreen({ screenId: 'accounts' }),
  });
  return () => {
    settings();
    action();
    item();
    screen();
  };
}
