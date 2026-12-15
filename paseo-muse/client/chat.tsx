import { HintButton, useKeyboardInset, chooseFiles, readChunk, type LocalFile } from './web';
import { useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@getpaseo/plugin/client/ui';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Reply } from './reply';
import { history, sendMessage, upload, type Quote } from '../shared/chat';

type Props = Pick<PluginScreenProps, 'host' | 'theme'> & {
  account: { id: string; label: string };
  english: boolean;
  blocked: string;
  close: () => void;
};

export function Chat({ english, host, theme, account, blocked, close }: Props) {
  const t = (vi: string, en: string) => (english ? en : vi);
  const colors = theme.colors;
  const text = { color: colors.foreground, fontSize: 14, lineHeight: 21 };
  const muted = { color: colors.foregroundMuted, fontSize: 13 };
  const [quote, setQuote] = useState<Quote>();
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  const [fresh, setFresh] = useState(false);
  const panel = useRef<View>(null);
  const keyboardInset = useKeyboardInset(panel);
  const scroll = useRef<ScrollView>(null);
  const read = useRpc(history);
  const send = useRpc(sendMessage);
  const push = useRpc(upload);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [fileError, setFileError] = useState('');
  const [progress, setProgress] = useState('');
  function attach(selected: LocalFile[]) {
    const all = [...files, ...selected];
    if (all.length > 10 || all.reduce((n, f) => n + f.size, 0) > 30 * 1024 * 1024) {
      setFileError(t('Tối đa 10 tệp, tổng dung lượng 30 MB.', 'Up to 10 files, 30 MB in total.'));
    } else if (all.some((f) => !f.size || f.size > 10 * 1024 * 1024)) {
      setFileError(
        t('Chọn tệp có nội dung, tối đa 10 MB mỗi tệp.', 'Select a nonempty file of up to 10 MB.'),
      );
    } else {
      setFileError('');
      setFiles(all);
    }
  }
  const cache = useQueryClient();
  const accountId = account.id;
  const queryKey = ['muse-chat', host.id, accountId];
  const [sending, setSending] = useState(false);
  const messages = useQuery({
    enabled: !sending,
    queryKey,
    queryFn: () => read({ accountId }),
    refetchInterval: (q) => (q.state.data?.at(-1)?.status === 'running' ? 1200 : 5000),
    retry: false,
  });
  const lastStatus = messages.data?.at(-1)?.status;
  const previousStatus = useRef(lastStatus);
  useEffect(() => {
    if (previousStatus.current === 'running' && lastStatus && lastStatus !== 'running') {
      void cache.invalidateQueries({ queryKey: ['muse-accounts', host.id] });
    }
    previousStatus.current = lastStatus;
  }, [cache, host.id, lastStatus]);
  const mutation = useMutation({
    mutationFn: async ({
      attachments,
      quote,
      ...message
    }: {
      quote?: Quote;
      accountId: string;
      prompt: string;
      newChat: boolean;
      attachments: LocalFile[];
    }) => {
      const uploads: string[] = [];
      for (const file of attachments) {
        let id: string | undefined;
        let offset = 0;
        while (offset < file.size) {
          setProgress(
            t('Đang tải tệp ', 'Uploading ') +
              (uploads.length + 1) +
              '/' +
              attachments.length +
              ' · ' +
              Math.floor((offset * 100) / file.size) +
              '%',
          );
          const chunk = await push({
            accountId,
            id,
            name: file.name,
            size: file.size,
            offset,
            data: await readChunk(file, offset),
          });
          id = chunk.id;
          offset = chunk.next;
        }
        if (id) uploads.push(id);
      }
      setProgress('');
      return send({
        ...message,
        ...(uploads.length ? { uploads } : {}),
        ...(quote && { replyTo: { id: quote.id, role: quote.role } }),
      });
    },
    retry: false,
    onSuccess: (turn, sent) => {
      cache.setQueryData(queryKey, (previous: typeof messages.data) => {
        const history = sent.newChat ? [] : (previous ?? []);
        return [...history.filter((item) => item.id !== turn.id), turn].slice(-30);
      });
      setFresh(false);
      void cache.invalidateQueries({ queryKey: ['muse-accounts', host.id] });
    },
    onError: (_, sent) => {
      setDraft((value) => value || sent.prompt);
      setFiles(sent.attachments);
      setQuote(sent.quote);
    },
    onSettled: () => {
      setProgress('');
      setSending(false);
      void cache.invalidateQueries({ queryKey });
    },
  });
  const historyTurns = fresh ? [] : (messages.data ?? []);
  const pending = sending ? mutation.variables : undefined;
  const turns: typeof historyTurns = pending
    ? [
        ...historyTurns,
        {
          replyTo: pending.quote,
          id: 'pending',
          prompt: pending.prompt,
          status: 'running',
          fileNames: pending.attachments.map((file) => file.name),
        },
      ]
    : historyTurns;
  const latestId = turns.at(-1)?.id;
  function scrollToLatest() {
    scroll.current?.scrollToEnd({ animated: false });
  }
  useEffect(() => {
    // A full history can replace a turn without changing its total height.
    const timer = setTimeout(scrollToLatest, 0);
    return () => clearTimeout(timer);
  }, [latestId, lastStatus, keyboardInset]);
  const waiting = sending || mutation.isPending || turns.at(-1)?.status === 'running';
  const disabled = waiting || !!blocked || !messages.isSuccess || !draft.trim();
  function submit(choice?: string) {
    const prompt = choice ?? draft.trim();
    if (waiting || blocked || !messages.isSuccess || !prompt) return;
    void cache.cancelQueries({ queryKey });
    setSending(true);
    if (choice === undefined) setDraft('');
    setFiles([]);
    setFileError('');
    setQuote(undefined);
    mutation.mutate({ accountId, prompt, newChat: fresh, attachments: files, quote });
    input.current?.focus();
  }
  function replyButton(id: string, role: Quote['role'], value: string) {
    const label =
      role === 'muse'
        ? t('Trả lời Muse', 'Reply to Muse')
        : t('Trả lời tin của bạn', 'Reply to your message');
    const excerpt =
      value.replace(/\[\[hatch_widget:[\w.-]+\]\]/g, '').trim() || t('[Nội dung đa phương tiện]', '[Media]');
    return (
      <HintButton
        accessibilityRole="button"
        accessibilityLabel={label}
        hint={label}
        disabled={sending}
        onPress={() => {
          setQuote({ id, role, excerpt });
          input.current?.focus();
        }}
        style={({ pressed }) => ({
          padding: 6,
          borderRadius: 8,
          backgroundColor: pressed ? colors.surface2 : 'transparent',
        })}
      >
        <Icon name="Reply" size={16} color={colors.foregroundMuted} />
      </HintButton>
    );
  }
  function preview(item: Quote, editing = false) {
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderLeftWidth: 3,
          borderColor: colors.accent,
          paddingLeft: 10,
          paddingVertical: 4,
          minWidth: 0,
        }}
      >
        <View style={{ flexShrink: 1, flexGrow: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ ...muted, fontWeight: '600' }}>
            {item.role === 'muse' ? t('Trả lời Muse', 'Reply to Muse') : t('Trả lời bạn', 'Reply to you')}
          </Text>
          <Text numberOfLines={2} style={muted}>
            {item.excerpt}
          </Text>
        </View>
        {editing && (
          <HintButton
            accessibilityRole="button"
            accessibilityLabel={t('Bỏ trích dẫn', 'Cancel reply')}
            hint={t('Bỏ trích dẫn', 'Cancel reply')}
            onPress={() => {
              setQuote(undefined);
              input.current?.focus();
            }}
            style={{ padding: 6 }}
          >
            <Icon name="X" size={16} color={colors.foregroundMuted} />
          </HintButton>
        )}
      </View>
    );
  }
  return (
    <View
      ref={panel}
      style={{
        flex: 1,
        minHeight: 0,
        paddingBottom: keyboardInset,
        backgroundColor: colors.surface0,
        borderLeftWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View
        style={{
          padding: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          borderBottomWidth: 1,
          borderColor: colors.border,
        }}
      >
        <View style={{ backgroundColor: colors.surface2, borderRadius: 12, padding: 9 }}>
          <Icon name="MessagesSquare" size={19} color={colors.foreground} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ ...text, fontWeight: '700', fontSize: 16 }}>
            {t('Chat với Muse', 'Chat with Muse')}
          </Text>
          <Text selectable numberOfLines={1} style={muted}>
            {account.label}
          </Text>
        </View>
        <HintButton
          accessibilityRole="button"
          hint={t('Bắt đầu cuộc trò chuyện mới', 'Start a new conversation')}
          disabled={waiting || !turns.length}
          style={({ pressed }) => ({
            backgroundColor: pressed ? colors.surface2 : colors.surface1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            borderRadius: 10,
            paddingVertical: 8,
            paddingHorizontal: 10,
            opacity: waiting || !turns.length ? 0.55 : 1,
          })}
          onPress={() => {
            setFresh(true);
            setQuote(undefined);
            mutation.reset();
            input.current?.focus();
          }}
        >
          <Icon name="SquarePen" size={15} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: '600' }}>
            {t('Chat mới', 'New chat')}
          </Text>
        </HintButton>
        <HintButton
          accessibilityRole="button"
          accessibilityLabel={t('Đóng chat', 'Close chat')}
          hint={t('Đóng khung chat', 'Close chat')}
          hitSlop={8}
          onPress={close}
        >
          <Icon name="X" size={20} color={colors.foregroundMuted} />
        </HintButton>
      </View>
      <ScrollView
        ref={scroll}
        style={{ flex: 1, minHeight: 0 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 18, gap: 24, flexGrow: 1 }}
        onLayout={scrollToLatest}
        onContentSizeChange={scrollToLatest}
      >
        {messages.isPending && <Text style={muted}>{t('Đang tải tin nhắn…', 'Loading messages…')}</Text>}
        {messages.isSuccess && !turns.length && (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
            <Icon name="MessageCircle" size={32} color={colors.foregroundMuted} />
            <Text style={{ ...text, fontSize: 17, fontWeight: '600' }}>
              {t('Bạn muốn hỏi Muse điều gì?', 'What would you like to ask Muse?')}
            </Text>
          </View>
        )}
        {turns.map((turn) => (
          <View key={turn.id} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
              {turn.id !== 'pending' && replyButton(turn.id, 'user', turn.prompt)}
              <View
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  maxWidth: '88%',
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 16,
                  borderBottomRightRadius: 5,
                  backgroundColor: colors.surface2,
                }}
              >
                {turn.replyTo && preview(turn.replyTo)}
                {turn.fileNames?.map((name, i) => (
                  <Text key={i} style={muted}>
                    📎 {name}
                  </Text>
                ))}
                <Text selectable style={text}>
                  {turn.prompt}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ ...muted, fontWeight: '600' }}>Muse</Text>
              {turn.status === 'done' && replyButton(turn.id, 'muse', turn.result ?? '')}
            </View>
            {turn.status === 'running' ? (
              <Text style={muted}>
                {turn.id === 'pending'
                  ? progress || t('Đang gửi…', 'Sending…')
                  : t('Đang trả lời…', 'Waiting for Muse…')}
              </Text>
            ) : turn.status === 'done' ? (
              <Reply
                theme={theme}
                host={host}
                accountId={accountId}
                jobId={turn.id}
                text={turn.result ?? ''}
                parts={turn.parts ?? []}
                disabled={
                  !!quote ||
                  !!files.length ||
                  waiting ||
                  !!blocked ||
                  !messages.isSuccess ||
                  turn !== turns.at(-1)
                }
                choose={submit}
              />
            ) : (
              <Text selectable style={{ ...text, color: colors.statusDanger }}>
                {turn.error || t('Cuộc trò chuyện bị gián đoạn.', 'Conversation interrupted.')}
              </Text>
            )}
          </View>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingBottom: 14, paddingTop: 8, gap: 8 }}>
        {quote && preview(quote, true)}
        {mutation.isError && mutation.variables.prompt !== draft.trim() && (
          <HintButton
            accessibilityRole="button"
            hint={t('Giữ cả nội dung đang soạn', 'Keep your draft as well')}
            onPress={() => {
              setDraft((value) => [mutation.variables.prompt, value].filter(Boolean).join('\n'));
              mutation.reset();
              input.current?.focus();
            }}
          >
            <Text style={{ color: colors.foreground }}>
              {t('Khôi phục tin chưa gửi', 'Restore unsent message')}
            </Text>
          </HintButton>
        )}
        {!!fileError && <Text style={{ ...muted, color: colors.statusDanger }}>{fileError}</Text>}
        {!!files.length && (
          <ScrollView style={{ maxHeight: 112 }} keyboardShouldPersistTaps="handled">
            {files.map((file, index) => (
              <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="Paperclip" size={15} color={colors.foregroundMuted} />
                <Text numberOfLines={1} ellipsizeMode="middle" style={{ ...muted, flex: 1 }}>
                  {file.name}
                </Text>
                <Text style={muted}>{Math.ceil(file.size / 1024)} KB</Text>
                <HintButton
                  accessibilityRole="button"
                  accessibilityLabel={t('Bỏ ', 'Remove ') + file.name}
                  hint={t('Bỏ tệp', 'Remove file')}
                  disabled={mutation.isPending}
                  onPress={() => {
                    setFileError('');
                    setFiles(files.filter((_, i) => i !== index));
                  }}
                  style={{ padding: 8 }}
                >
                  <Icon name="X" size={16} color={colors.foreground} />
                </HintButton>
              </View>
            ))}
            {!draft.trim() && (
              <Text style={muted}>
                {t('Nhập yêu cầu để gửi cùng tệp.', 'Add a message to send these files.')}
              </Text>
            )}
          </ScrollView>
        )}
        {!!blocked && !waiting && <Text style={muted}>{blocked}</Text>}
        {(messages.error || mutation.error) && (
          <Text selectable style={{ color: colors.statusDanger }}>
            {messages.error?.message || mutation.error?.message}
          </Text>
        )}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 10,
            padding: 8,
            paddingLeft: 15,
            backgroundColor: colors.surface1,
            borderRadius: 19,
            borderWidth: 1,
            borderColor: focused ? colors.accent : colors.border,
          }}
        >
          {Platform.OS === 'web' && (
            <HintButton
              accessibilityRole="button"
              accessibilityLabel={t('Đính kèm tệp', 'Attach files')}
              hint={t(
                'Chọn ảnh hoặc tài liệu · tối đa 10 MB mỗi tệp',
                'Choose images or documents · 10 MB per file',
              )}
              disabled={mutation.isPending}
              onPress={() => chooseFiles(attach)}
              style={{ height: 38, width: 28, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="Paperclip" size={19} color={colors.foreground} />
            </HintButton>
          )}
          <TextInput
            ref={input}
            accessibilityLabel={t('Tin nhắn', 'Message')}
            placeholder={t('Nhắn cho Muse…', 'Message Muse…')}
            placeholderTextColor={colors.foregroundMuted}
            multiline
            numberOfLines={1}
            maxLength={8000}
            value={draft}
            onChangeText={setDraft}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyPress={(event) => {
              if (Platform.OS !== 'web') return;
              const key = event.nativeEvent as typeof event.nativeEvent & {
                shiftKey?: boolean;
                isComposing?: boolean;
                keyCode?: number;
                repeat?: boolean;
              };
              if (key.key !== 'Enter' || key.shiftKey || key.isComposing || key.keyCode === 229) return;
              event.preventDefault();
              event.stopPropagation();
              if (!key.repeat) submit();
            }}
            style={{
              ...text,
              flex: 1,
              minWidth: 0,
              fontSize: 16,
              minHeight: 38,
              maxHeight: keyboardInset ? 84 : 144,
              paddingVertical: 8,
              ...(Platform.OS === 'web'
                ? { outlineColor: 'transparent', outlineWidth: 0, fieldSizing: 'content' }
                : {}),
            }}
          />
          <HintButton
            accessibilityRole="button"
            accessibilityLabel={t('Gửi', 'Send')}
            hint={t('Gửi tin nhắn (Enter)', 'Send message (Enter)')}
            disabled={disabled}
            onPress={() => submit()}
            style={({ pressed }) => ({
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
              backgroundColor: disabled ? colors.surface2 : colors.accent,
            })}
          >
            <Icon
              name="ArrowUp"
              size={22}
              color={disabled ? colors.foregroundMuted : colors.accentForeground}
            />
          </HintButton>
        </View>
        {Platform.OS === 'web' && !keyboardInset && (
          <Text style={{ ...muted, fontSize: 12, textAlign: 'center' }}>
            {t('Enter để gửi · Shift + Enter để xuống dòng', 'Enter to send · Shift + Enter for a new line')}
          </Text>
        )}
      </View>
    </View>
  );
}
