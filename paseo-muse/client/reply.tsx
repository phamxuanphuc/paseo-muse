import { openExternalUrl, useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { Icon, Markdown } from '@getpaseo/plugin/client/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Image, Platform, Pressable, Text, View } from 'react-native';
import { media, type Part } from '../shared/chat';
import { Video } from './web';

type Context = Pick<PluginScreenProps, 'theme' | 'host'> & { accountId: string; jobId: string };

function Attachment({ host, accountId, jobId, theme, part, index }: Context & { part: Part; index: number }) {
  const read = useRpc(media);
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState(1.5);
  const video = part.kind === 'video';
  const supported = !video || Platform.OS === 'web';
  const file = useQuery({
    queryKey: ['muse-media', host.id, accountId, jobId, index, part.id],
    enabled: supported && !part.url,
    staleTime: Infinity,
    gcTime: 30000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const chunks: string[] = [];
      let offset = 0;
      while (!signal.aborted) {
        const chunk = await read({ accountId, jobId, index, offset });
        if (chunk.next <= offset || chunk.total > 32 * 1024 * 1024) break;
        chunks.push(chunk.data);
        if (chunk.next === chunk.total) return 'data:' + part.mime + ';base64,' + chunks.join('');
        offset = chunk.next;
      }
      throw new Error('Không tải được tệp.');
    },
  });
  const src = part.url || file.data;
  const muted = { color: theme.colors.foregroundMuted, fontSize: 13 };
  if (!supported) return <Text style={muted}>Mở Paseo Web để xem video.</Text>;
  if (failed || file.isError)
    return <Text style={muted}>{file.error?.message || 'Không hiển thị được tệp này.'}</Text>;
  if (!src) return <Text style={muted}>{video ? 'Đang tải video…' : 'Đang tải ảnh…'}</Text>;
  return (
    <View style={{ gap: 4 }}>
      {video ? (
        <Video src={src} onError={() => setFailed(true)} />
      ) : (
        <Image
          accessibilityLabel={part.label || 'Ảnh từ Muse'}
          source={{ uri: src }}
          resizeMode="contain"
          style={{ width: '100%', aspectRatio: ratio, maxHeight: 540, borderRadius: 10 }}
          onLoad={({ nativeEvent: { source } }) => {
            if (source?.height && source.width) setRatio(source.width / source.height);
          }}
          onError={() => setFailed(true)}
        />
      )}
      {!!part.label && (
        <Text selectable style={muted}>
          {part.label}
        </Text>
      )}
    </View>
  );
}

type Props = Context & { text: string; parts: Part[]; choose: (label: string) => void; disabled: boolean };

export function Reply({ text, parts, choose, disabled, ...context }: Props) {
  const colors = context.theme.colors;
  const used = new Set<number>();
  function render(part: Part, index: number) {
    used.add(index);
    if (part.kind === 'image' || part.kind === 'video') {
      return <Attachment key={index} {...context} part={part} index={index} />;
    }
    const link = part.url;
    const passive = part.kind === 'action' || (part.kind === 'option' && disabled);
    const color = passive ? colors.foregroundMuted : colors.foreground;
    return (
      <Pressable
        key={index}
        disabled={passive}
        accessibilityRole={passive ? 'text' : link ? 'link' : 'button'}
        onPress={() => (link ? void openExternalUrl(link).catch(() => {}) : choose(part.label))}
        style={({ pressed }) => ({
          flexDirection: 'row',
          gap: 8,
          alignItems: 'center',
          padding: 11,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 10,
          backgroundColor: pressed ? colors.surface2 : colors.surface1,
        })}
      >
        <Icon
          name={link ? 'ExternalLink' : part.kind === 'action' ? 'Activity' : 'ArrowUpRight'}
          color={color}
          size={16}
        />
        <Text style={{ flex: 1, color, fontSize: 14, lineHeight: 20 }}>{part.label}</Text>
      </Pressable>
    );
  }
  const blocks = text.split(/(\[\[hatch_widget:[\w.-]+\]\])/g);
  return (
    <View style={{ gap: 8, minWidth: 0 }}>
      {blocks.map((block, i) => {
        if (i % 2 === 0) return block.trim() ? <Markdown key={'text' + i}>{block}</Markdown> : null;
        const id = block.slice('[[hatch_widget:'.length, -2);
        const matched = parts.map((part, index) =>
          part.id === id && !used.has(index) ? render(part, index) : null,
        );
        return matched.some(Boolean) ? matched : null;
      })}
      {parts.map((part, index) => (used.has(index) ? null : render(part, index)))}
      {!parts.length && !blocks.some((b, i) => i % 2 === 0 && b.trim()) && (
        <Text style={{ color: colors.foregroundMuted }}>Chưa có nội dung để hiển thị.</Text>
      )}
    </View>
  );
}
