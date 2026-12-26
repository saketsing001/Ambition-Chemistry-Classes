import { Pressable, Text, View, type TextProps } from 'react-native'
import Svg, { Path, Circle } from 'react-native-svg'

export const colors = {
  red: '#FCE5E5', redInk: '#963737', greenInk: '#185B42',
  ink: '#19243D', muted: '#475467', royal: '#3457D5', deep: '#203BA5', surface: '#FFFFFF',
  canvas: '#FAF9F6', blue: '#E8EEFF', amber: '#FFF2D6', amberInk: '#805512', sage: '#DDEFE4', violet: '#EFEAFB', line: '#DAE0EB',
}
export const space = { small: 8, gap: 12, inset: 20, section: 24 }
export function Label({ size = 14, weight = 600, color = colors.ink, style, ...props }:
  TextProps & { size?: number; weight?: 500 | 600 | 700; color?: string }) {
  return <Text {...props} style={[{ fontFamily: 'Manrope' + weight, fontSize: size, color }, style]} />
}

const icons = {
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  chart: 'M3 3v18h18M6 15l5-6 4 3 6-8M16 4h5v5',
  wallet: 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v14h17V8M21 12h-6v4h6Z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0Z',
  bell: 'M5 11a7 7 0 0 1 14 0v4l2 3H3l2-3ZM10 21q2 2 4 0M12 2v2',
  list: 'M8 5H4v16h16V5h-4M8 3h8v4H8ZM8 12h8M8 16h5',
  check: 'M3 4h18v16H3ZM6 12l3 3 5-6M16 10h2m-2 4h2',
  back: 'M21 12H3m8-8-8 8 8 8',
}
export function Icon({ name, color = colors.ink }: { name: keyof typeof icons; color?: string }) {
  return <Svg width={22} height={22} viewBox="0 0 24 24"><Path d={icons[name]} fill="none"
    stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>
}

export function Flask() {
  return <Svg width={82} height={88} viewBox="0 0 82 88">
    <Path d="M32 6h18m-16 0v20L14 70q-4 10 7 10h40q11 0 7-10L48 26V6"
      stroke="white" strokeWidth={3} strokeLinejoin="round" fill="none"/>
    <Path d="M29 44q6-5 13 0t11 0l13 27q2 6-5 6H21q-7 0-4-6Z" fill="#FFC458"/>
    <Path d="M4 24h10M9 19v10m55 3h10m-5-5v10" stroke="#C5D6FF" strokeWidth={2}/>
    {[32,44,50].map((x,i) => <Circle key={x} cx={x} cy={[63,53,69][i]} r={2.6} fill="white"/>)}
  </Svg>
}

export function Button({ label, onPress, inverse = false }: { label: string; onPress: () => void; inverse?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({
    alignItems: 'center', justifyContent: 'center', padding: 12, minHeight: 52, borderRadius: 12,
    backgroundColor: inverse ? colors.surface : colors.royal, opacity: pressed ? 0.8 : 1,
  })}><Label color={inverse ? colors.deep : colors.surface}>{label}</Label></Pressable>
}

export function Message({ text, retry, tone = 'neutral' }: {
  text: string
  retry?: () => void
  tone?: 'neutral' | 'error' | 'success'
}) {
  const bg = tone === 'error' ? colors.red : tone === 'success' ? colors.sage : colors.surface
  const fg = tone === 'error' ? colors.redInk : tone === 'success' ? colors.greenInk : colors.muted
  return <View style={{ gap: 12, padding: 16, backgroundColor: bg, borderRadius: 16 }}>
    <Label
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      color={fg}
    >
      {text}
    </Label>
    {retry && <Button label="Try again" onPress={retry} />}
  </View>
}

export function ProgressRing({ value, color }: { value: number | null; color: string }) {
  const length = 26 * Math.PI
  return <Svg width={32} height={32} viewBox="0 0 32 32" accessible={false}>
    <Circle cx={16} cy={16} r={13} fill="none" stroke="#FFFFFF" strokeWidth={3} />
    {!!value && <Circle cx={16} cy={16} r={13} fill="none" stroke={color} strokeWidth={3}
      strokeDasharray={[length * value / 100, length]} strokeLinecap="round" rotation={-90} origin="16,16" />}
  </Svg>
}

export function ActivityRow({ title, subtitle, icon, tint, onPress }: {
  title: string; subtitle: string; icon: keyof typeof icons; tint: string; onPress: () => void
}) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({
    flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12, marginBottom: 8,
    backgroundColor: pressed ? colors.blue : colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 14,
  })}>
    <View style={{ backgroundColor: tint, padding: 9, borderRadius: 12 }}><Icon name={icon} /></View>
    <View style={{ flex: 1, gap: 4 }}>
      <Label weight={700}>{title}</Label>
      <Label size={12} color={colors.muted}>{subtitle}</Label>
    </View>
  </Pressable>
}
