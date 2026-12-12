import { View } from 'react-native'
import Svg, { Defs, LinearGradient, Polygon, Polyline, Stop } from 'react-native-svg'

import { useVyronaTheme } from '@/theme/vyrona-theme'

export function SparklineSvg({
  values,
  width = 120,
  height = 36,
  positive,
}: {
  values: number[]
  width?: number
  height?: number
  positive?: boolean
}) {
  const { colors } = useVyronaTheme()
  const clean = values.filter((v) => Number.isFinite(v))
  if (clean.length < 2) {
    return <View style={{ width, height }} />
  }

  const min = Math.min(...clean)
  const max = Math.max(...clean)
  const range = max - min || 1
  const padY = 3

  const coords = clean.map((val, idx) => {
    const x = (idx / (clean.length - 1)) * width
    const y = height - padY - ((val - min) / range) * (height - padY * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const isUp = positive ?? clean[clean.length - 1] >= clean[0]
  const strokeColor = isUp ? colors.signalMint : colors.danger
  const polylinePoints = coords.join(' ')
  const areaPoints = `0,${height} ${polylinePoints} ${width},${height}`
  const gradId = isUp ? `sparkUp_${colors.mode}` : `sparkDown_${colors.mode}`

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={strokeColor} stopOpacity="0.24" />
          <Stop offset="1" stopColor={strokeColor} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Polygon points={areaPoints} fill={`url(#${gradId})`} />
      <Polyline
        fill="none"
        points={polylinePoints}
        stroke={strokeColor}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  )
}
