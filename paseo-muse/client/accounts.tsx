import { HintButton } from './web';
import { Chat } from './chat';
import { useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Icon } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { list, signIn, healthCheck } from '../shared/accounts';

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
export function Accounts({ host, layout, theme }: PluginScreenProps) {
  const [english, setEnglish] = useState(false);
  const t = (vi: string, en: string) => (english ? en : vi);
  const steps = {
    submitted: t('Đã điền email. Đang chờ Muse phản hồi…', 'Email entered. Waiting for Muse…'),
    verify: t('Muse đang yêu cầu mã. Nhập mã trực tiếp trên trang Muse.', 'Enter the code on the Muse page.'),
    manual: t('Hãy kiểm tra yêu cầu xác thực trên trang Muse.', 'Complete verification on the Muse page.'),
    finishing: t('Đang xác nhận đăng nhập với Musebridge…', 'Confirming sign-in…'),
  };

  const read = useRpc(list);
  const login = useRpc(signIn);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['muse-accounts', host.id],
    queryFn: () => read({}),
    refetchInterval: (query) => (query.state.data?.signIn.status === 'pending' ? 1800 : 5000),
    retry: false,
  });
  const check = useRpc(healthCheck);
  const health = useMutation({
    mutationFn: async () => {
      let run = await check({});
      while (run.pending) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        run = await check({ runId: run.runId });
      }
      if (run.error) throw new Error(run.error);
    },
    retry: false,
    onSettled: async () => {
      await query.refetch();
    },
  });
  const mutation = useMutation({
    mutationFn: login,
    gcTime: 0,
    onSuccess: async (_, input) => {
      setAdding(false);
      if ('label' in input) setLabel('');
      setSearch('');
      await query.refetch();
    },
  });

  const colors = theme.colors;
  const [selected, select] = useState('');
  const [width, setWidth] = useState(0);
  const overlay = width < 1000;
  const compact = layout.compact || (!!selected && !overlay && width < 1180);
  const text = { color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 };
  const inputStyle = {
    ...text,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface0,
  };
  const row = {
    flexDirection: compact ? ('column' as const) : ('row' as const),
    gap: 10,
    alignItems: compact ? ('stretch' as const) : ('center' as const),
  };
  const panel = {
    borderRadius: 14,
    backgroundColor: colors.surface1,
    borderColor: colors.border,
    borderWidth: 1,
    padding: compact ? 14 : 20,
    gap: 12,
  };
  const accounts = (query.data?.accounts ?? []).map((account, index) => ({
    ...account,
    displayName: `#${String(index + 1).padStart(2, '0')} ${account.label}`,
  }));
  const chosen = accounts.find((a) => a.id === selected);
  const session = query.data?.signIn;
  const pending = session?.status === 'pending' || mutation.isPending;
  const unavailable = pending || !query.data || query.isError;
  const target = accounts.find((a) => a.id === session?.accountId)?.label || session?.label;
  const error =
    health.error?.message ||
    query.error?.message ||
    mutation.error?.message ||
    (!mutation.isPending && session?.error);
  const filter = search.trim().toLowerCase();
  const visible = accounts.filter((a) => (a.displayName + ' ' + a.id).toLowerCase().includes(filter));
  const connected = accounts.filter((a) => a.status === 'signed_in').length;

  const canAdd = !unavailable && isEmail(label.trim());
  function addAccount() {
    if (canAdd) mutation.mutate({ label: label.trim(), byEmail: true });
  }

  function button(icon: string, title: string, press: () => void, disabled: boolean, primary = false) {
    const color = primary ? colors.accentForeground : colors.foreground;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        disabled={disabled}
        onPress={press}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 7,
          backgroundColor: primary ? colors.accent : colors.surface2,
          borderRadius: 9,
          paddingHorizontal: 14,
          paddingVertical: 11,
          opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
        })}
      >
        <Icon name={icon} size={16} color={color} />
        <Text style={{ ...text, color, flexShrink: 1, textAlign: 'center', fontWeight: '600' }}>{title}</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ flex: 1, flexDirection: 'row' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView
        style={{ flex: 1, minWidth: 0, backgroundColor: colors.surface0 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: compact ? 14 : 28 }}
      >
        <View style={{ width: '100%', maxWidth: 800, alignSelf: 'center', gap: 18 }}>
          <View style={row}>
            <View style={{ flexGrow: 1, gap: 4 }}>
              <Text style={{ ...text, fontSize: theme.fontSize?.['2xl'] ?? 24, fontWeight: '700' }}>
                {t('Tài khoản Muse', 'Muse accounts')}
              </Text>
              <Text style={muted}>
                {host.label} ·{' '}
                {query.isError
                  ? t('Mất kết nối', 'Disconnected')
                  : query.data
                    ? connected + '/' + accounts.length + t(' đã đăng nhập', ' signed in')
                    : t('Đang kết nối…', 'Connecting…')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={english ? 'VI' : 'English'}
                style={{ justifyContent: 'center', padding: 6 }}
                onPress={() => setEnglish(!english)}
              >
                <Text style={muted}>{english ? 'VI' : 'EN'}</Text>
              </Pressable>
              {button(
                'RefreshCw',
                t('Làm mới', 'Refresh'),
                () => {
                  void query.refetch();
                },
                query.isFetching,
              )}
              {button(
                adding ? 'X' : 'UserPlus',
                adding ? t('Đóng', 'Close') : t('Thêm tài khoản', 'Add account'),
                () => {
                  select('');
                  setAdding(!adding);
                },
                pending,
                !adding,
              )}
            </View>
          </View>
          {adding && (
            <View style={panel}>
              <Text style={{ ...text, fontWeight: '600' }}>{t('Email đăng nhập', 'Sign-in email')}</Text>
              <View style={row}>
                <TextInput
                  accessibilityLabel={t('Email đăng nhập', 'Sign-in email')}
                  placeholder="ban@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholderTextColor={colors.foregroundMuted}
                  value={label}
                  onChangeText={setLabel}
                  onSubmitEditing={addAccount}
                  returnKeyType="go"
                  maxLength={64}
                  editable={!pending}
                  style={[inputStyle, !compact && { flex: 1 }]}
                />
                {button('UserPlus', t('Thêm tài khoản', 'Add account'), addAccount, !canAdd, true)}
              </View>
              <Text style={muted}>
                {t(
                  'Khi bạn thêm tài khoản, Chrome sẽ tự mở trên máy chủ và điền email. Nhập OTP trên trang Muse qua Remote Desktop.',
                  'Chrome opens on the host and enters your email. Enter the code on the Muse page.',
                )}
              </Text>
            </View>
          )}
          {error ? (
            <Text selectable style={{ ...text, color: colors.statusDanger }}>
              {error}
            </Text>
          ) : pending ? (
            <Text style={{ ...text, color: colors.statusWarning }}>
              {session?.step
                ? steps[session.step]
                : t('Đang chờ đăng nhập ', 'Waiting for sign-in ') + (target || '') + '…'}
            </Text>
          ) : (
            session?.status === 'done' && (
              <Text style={{ ...text, color: colors.statusSuccess }}>
                {t('Đã đăng nhập ', 'Signed in as ')}
                {target}.
              </Text>
            )
          )}
          {pending && (
            <Text style={muted}>
              {t(
                'Dùng Remote Desktop để mở cửa sổ Chromium trên máy chủ và hoàn tất đăng nhập.',
                'Use Remote Desktop to finish signing in on the host.',
              )}
            </Text>
          )}
          {query.data && (
            <View style={panel}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                {button(
                  'Activity',
                  health.isPending
                    ? t('Đang kiểm tra…', 'Checking…')
                    : t('Kiểm tra kết nối', 'Check connection'),
                  () => health.mutate(),
                  health.isPending || !accounts.length,
                )}
                <Text style={muted}>
                  {accounts.filter((a) => a.health?.state === 'error').length}
                  {t(' lỗi kết nối', ' connection errors')}
                </Text>
              </View>
              <TextInput
                accessibilityLabel={t('Tìm tài khoản', 'Find account')}
                placeholder={t('Tìm theo tên hoặc ID', 'Search by name or ID')}
                placeholderTextColor={colors.foregroundMuted}
                style={inputStyle}
                value={search}
                onChangeText={setSearch}
              />
              {visible.map((account, index) => {
                const failed = account.health?.state === 'error';
                const firstError = failed && visible[index - 1]?.health?.state !== 'error';
                const busy = account.busy > 0 || account.locked;
                const signedIn = account.status === 'signed_in' && account.health?.state !== 'signed_out';
                const loginAgain = () =>
                  mutation.mutate({ accountId: account.id, byEmail: isEmail(account.label) });
                const status = account.checking
                  ? t('Đang kiểm tra…', 'Checking…')
                  : failed
                    ? t('Lỗi kết nối', 'Connection error')
                    : query.isError
                      ? t('Chưa đồng bộ', 'Sync unavailable')
                      : busy
                        ? account.busy + t(' việc đang chạy', ' active')
                        : signedIn
                          ? t('Sẵn sàng', 'Ready')
                          : t('Cần đăng nhập', 'Sign in required');
                return (
                  <View key={account.id} style={{ gap: 10 }}>
                    {firstError && (
                      <Text style={{ ...text, color: colors.statusDanger, fontWeight: '600' }}>
                        {t('Lỗi kết nối', 'Connection error')}
                      </Text>
                    )}
                    <View
                      style={[
                        row,
                        signedIn && { flexDirection: 'row', alignItems: 'center', gap: 6 },
                        { borderTopWidth: 1, borderColor: colors.border, paddingTop: 12 },
                      ]}
                    >
                      <HintButton
                        grow
                        accessibilityRole="button"
                        accessibilityLabel={t('Chat với ', 'Chat with ') + account.label}
                        hint={signedIn ? t('Chat với ', 'Chat with ') + account.label : account.label}
                        disabled={!signedIn || pending}
                        onPress={() => {
                          setAdding(false);
                          select(account.id);
                        }}
                        style={({ pressed }) => ({
                          flexGrow: 1,
                          flexShrink: 1,
                          minWidth: 0,
                          padding: 8,
                          gap: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          borderRadius: 9,
                          backgroundColor:
                            pressed || selected === account.id ? colors.surface2 : 'transparent',
                        })}
                      >
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="middle"
                            style={{ ...text, fontWeight: '600' }}
                          >
                            {account.displayName}
                          </Text>
                          <Text numberOfLines={1} style={muted}>
                            ID · {account.id}
                          </Text>
                          {!!account.skills?.length && (
                            <Text numberOfLines={1} style={muted}>
                              Skill · {account.skills.join(', ')}
                            </Text>
                          )}
                          {!!account.health && (
                            <Text style={muted}>
                              {t('Kiểm tra lúc ', 'Checked at ')}
                              {new Date(account.health.checkedAt).toLocaleTimeString('vi-VN')}
                            </Text>
                          )}
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text
                            style={{
                              ...text,
                              color: failed
                                ? colors.statusDanger
                                : signedIn && !busy && !query.isError
                                  ? colors.statusSuccess
                                  : colors.statusWarning,
                            }}
                          >
                            {status}
                          </Text>
                          {signedIn && (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Icon name="MessageCircle" size={14} color={colors.foregroundMuted} />
                              <Text style={muted}>Chat</Text>
                            </View>
                          )}
                        </View>
                      </HintButton>
                      {signedIn ? (
                        <HintButton
                          accessibilityRole="button"
                          accessibilityLabel={t('Đăng nhập lại ', 'Sign in again to ') + account.label}
                          hint={
                            t('Đăng nhập lại ', 'Sign in again to ') +
                            account.label +
                            t(' trên máy chủ', ' on host')
                          }
                          disabled={unavailable || !!account.checking || !!busy}
                          hitSlop={4}
                          onPress={loginAgain}
                          style={({ pressed }) => ({
                            width: 34,
                            height: 34,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: pressed ? colors.surface2 : 'transparent',
                            borderRadius: 8,
                            opacity: unavailable || busy ? 0.45 : 1,
                          })}
                        >
                          <Icon name="LogIn" size={17} color={colors.foregroundMuted} />
                        </HintButton>
                      ) : (
                        button(
                          'Monitor',
                          t('Mở Chrome trên máy chủ', 'Open Chrome on host'),
                          loginAgain,
                          unavailable || !!account.checking || !!busy,
                          true,
                        )
                      )}
                    </View>
                  </View>
                );
              })}
              {!visible.length && (
                <Text style={muted}>
                  {filter
                    ? t('Không có tài khoản phù hợp.', 'No matching accounts.')
                    : t('Chưa có tài khoản Muse.', 'No accounts yet.')}
                </Text>
              )}
              <Text style={muted}>
                {t('Musebridge trên máy này · Cập nhật lúc ', 'Musebridge on this host · Updated ')}
                {new Date(query.data.syncedAt).toLocaleTimeString('vi-VN')}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
      {chosen && !pending && (
        <View
          style={
            overlay
              ? { position: 'absolute', right: 0, top: 0, bottom: 0, width: '100%', maxWidth: 460 }
              : { width: '38%', maxWidth: 540 }
          }
        >
          <Chat
            english={english}
            key={host.id + '/' + chosen.id}
            host={host}
            theme={theme}
            account={{ id: chosen.id, label: chosen.displayName }}
            close={() => select('')}
            blocked={
              query.isError
                ? t('Mất kết nối với Muse.', 'Disconnected from Muse.')
                : chosen.status !== 'signed_in'
                  ? t('Hãy đăng nhập lại.', 'Please sign in again.')
                  : chosen.checking
                    ? t('Đang kiểm tra kết nối…', 'Checking connection…')
                    : chosen.busy || chosen.locked
                      ? t('Tài khoản đang bận.', 'Account is busy.')
                      : ''
            }
          />
        </View>
      )}
    </View>
  );
}
