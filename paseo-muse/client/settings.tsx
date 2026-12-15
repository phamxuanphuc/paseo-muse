import { useRpc, type PluginSurfaceProps } from '@getpaseo/plugin/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch, Text, View } from 'react-native';
import { mcpSetting } from '../shared/settings';

export function Settings({ host, theme }: PluginSurfaceProps) {
  const rpc = useRpc(mcpSetting);
  const cache = useQueryClient();
  const queryKey = ['muse-mcp', host.id];
  const state = useQuery({ queryKey, queryFn: () => rpc({}), retry: false, refetchInterval: 10000 });
  const change = useMutation({
    mutationFn: (enabled: boolean) => rpc({ enabled }),
    onSuccess: (value) => cache.setQueryData(queryKey, value),
    onSettled: () => cache.invalidateQueries({ queryKey }),
    retry: false,
  });
  const colors = theme.colors;
  const error = change.error || state.error;
  return (
    <View style={{ gap: 12, paddingVertical: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: colors.foreground }}>
          Muse Workbench MCP
        </Text>
        {state.data ? (
          <Switch
            accessibilityLabel="Muse Workbench MCP"
            value={state.data.enabled}
            disabled={change.isPending || state.isError}
            onValueChange={(enabled) => change.mutate(enabled)}
          />
        ) : (
          !error && <Text style={{ color: colors.foregroundMuted }}>…</Text>
        )}
      </View>
      <Text style={{ color: colors.foregroundMuted, lineHeight: 21 }}>
        Cho phép Codex và Claude đã đăng ký MCP dùng các công cụ Muse trên máy chủ này. Khi tắt, các tác vụ
        đang chạy vẫn tiếp tục và bạn vẫn chat được trong Paseo.
      </Text>
      {error && (
        <Text selectable style={{ color: colors.statusDanger }}>
          {error.message}
        </Text>
      )}
    </View>
  );
}
