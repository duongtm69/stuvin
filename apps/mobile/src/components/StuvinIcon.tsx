/**
 * STUVIN Geometric Vector Icon System for React Native
 *
 * Implements canonical STUVIN design system icons matching Phosphor Icons:
 * - Pure React Native vector composition (zero native binary dependencies)
 * - Pixel-crisp geometric line & fill aesthetics
 * - Fully themeable (size, color, focused state)
 */

import { View, StyleSheet } from 'react-native'

export type StuvinIconName =
  | 'home'
  | 'calendar'
  | 'credit-card'
  | 'shopping-bag'
  | 'gift'
  | 'bell'
  | 'newspaper'
  | 'chat'
  | 'user'
  | 'gear'
  | 'trash'
  | 'sign-out'
  | 'map-pin'
  | 'search'
  | 'qr-code'
  | 'clock'
  | 'lock'
  | 'coffee'
  | 'shower'
  | 'dumbbell'
  | 'stuvin'
  | 'check'
  | 'chevron-right'
  | 'chevron-left'
  | 'heart'
  | 'star'
  | 'bookmark'
  | 'tag'
  | 'refresh'
  | 'warning'
  | 'close'
  | 'plus'
  | 'share'
  | 'play'
  // Phosphor-style PascalCase aliases
  | 'House'
  | 'CalendarBlank'
  | 'Calendar'
  | 'CreditCard'
  | 'ShoppingBag'
  | 'Tote'
  | 'Gift'
  | 'Bell'
  | 'Newspaper'
  | 'ChatCircleDots'
  | 'ChatDots'
  | 'User'
  | 'UserCircle'
  | 'Gear'
  | 'Trash'
  | 'SignOut'
  | 'MapPin'
  | 'MagnifyingGlass'
  | 'QrCode'
  | 'Clock'
  | 'Lock'
  | 'Coffee'
  | 'Shower'
  | 'Barbell'
  | 'Dumbbell'
  | 'Check'
  | 'CheckCircle'
  | 'CaretRight'
  | 'CaretLeft'
  | 'Heart'
  | 'Star'
  | 'Bookmark'
  | 'Tag'
  | 'ArrowsClockwise'
  | 'WarningCircle'
  | 'X'
  | 'Plus'
  | 'ShareNetwork'
  | 'Stuvin'
  | 'eye'
  | 'eye-slash'
  | 'Eye'
  | 'EyeSlash'

export interface StuvinIconProps {
  name: StuvinIconName | string
  size?: number
  color?: string
  focused?: boolean
}

export function StuvinIcon({
  name,
  size = 20,
  color = '#4f46e5',
  focused = false,
}: StuvinIconProps) {
  const s = size
  const scale = s / 24

  const key = String(name).toLowerCase().replace(/[^a-z]/g, '')

  if (key === 'home' || key === 'house') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Roof */}
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: 8 * scale,
            borderRightWidth: 8 * scale,
            borderBottomWidth: 7 * scale,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: color,
          }}
        />
        {/* Body */}
        <View
          style={{
            width: 14 * scale,
            height: 10 * scale,
            borderWidth: 1.8 * scale,
            borderTopWidth: 0,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              width: 5 * scale,
              height: 5 * scale,
              backgroundColor: focused ? color : 'transparent',
              borderColor: color,
              borderWidth: 1 * scale,
              borderBottomWidth: 0,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'calendar' || key === 'calendarblank') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Top binder rings */}
        <View style={{ flexDirection: 'row', gap: 6 * scale, marginBottom: -2 * scale, zIndex: 1 }}>
          <View style={{ width: 2.5 * scale, height: 4 * scale, backgroundColor: color, borderRadius: 1 }} />
          <View style={{ width: 2.5 * scale, height: 4 * scale, backgroundColor: color, borderRadius: 1 }} />
        </View>
        {/* Calendar Body */}
        <View
          style={{
            width: 18 * scale,
            height: 16 * scale,
            borderRadius: 3.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            overflow: 'hidden',
          }}
        >
          {/* Header band */}
          <View style={{ height: 4.5 * scale, backgroundColor: color }} />
          {/* Grid dots */}
          <View style={{ flex: 1, padding: 2 * scale, flexDirection: 'row', flexWrap: 'wrap', gap: 2 * scale, justifyContent: 'center', alignItems: 'center' }}>
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
          </View>
        </View>
      </View>
    )
  }

  if (key === 'creditcard' || key === 'card' || key === 'membership') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 20 * scale,
            height: 14 * scale,
            borderRadius: 3 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            overflow: 'hidden',
            justifyContent: 'space-between',
            paddingBottom: 2 * scale,
          }}
        >
          {/* Magnetic Stripe */}
          <View style={{ width: '100%', height: 3.5 * scale, backgroundColor: color, marginTop: 2 * scale }} />
          {/* Microchip */}
          <View
            style={{
              width: 4 * scale,
              height: 3 * scale,
              borderRadius: 1,
              borderWidth: 1 * scale,
              borderColor: color,
              marginLeft: 2.5 * scale,
              backgroundColor: focused ? color : 'transparent',
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'shoppingbag' || key === 'tote' || key === 'products' || key === 'bag') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Bag Handle */}
        <View
          style={{
            width: 8 * scale,
            height: 5 * scale,
            borderTopLeftRadius: 4 * scale,
            borderTopRightRadius: 4 * scale,
            borderWidth: 1.8 * scale,
            borderBottomWidth: 0,
            borderColor: color,
            marginBottom: -1 * scale,
          }}
        />
        {/* Bag Body */}
        <View
          style={{
            width: 17 * scale,
            height: 14 * scale,
            borderRadius: 2.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 5 * scale, height: 1.5 * scale, backgroundColor: color, borderRadius: 1 }} />
        </View>
      </View>
    )
  }

  if (key === 'gift') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Bow loops */}
        <View style={{ flexDirection: 'row', gap: 2 * scale, marginBottom: -1 * scale }}>
          <View
            style={{
              width: 5 * scale,
              height: 3.5 * scale,
              borderRadius: 2 * scale,
              borderWidth: 1.5 * scale,
              borderColor: color,
            }}
          />
          <View
            style={{
              width: 5 * scale,
              height: 3.5 * scale,
              borderRadius: 2 * scale,
              borderWidth: 1.5 * scale,
              borderColor: color,
            }}
          />
        </View>
        {/* Lid */}
        <View
          style={{
            width: 18 * scale,
            height: 4 * scale,
            borderRadius: 1.5 * scale,
            borderWidth: 1.6 * scale,
            borderColor: color,
            alignItems: 'center',
          }}
        >
          <View style={{ width: 2.5 * scale, height: '100%', backgroundColor: color }} />
        </View>
        {/* Box Body */}
        <View
          style={{
            width: 15 * scale,
            height: 10 * scale,
            borderWidth: 1.6 * scale,
            borderTopWidth: 0,
            borderColor: color,
            borderBottomLeftRadius: 2.5 * scale,
            borderBottomRightRadius: 2.5 * scale,
            alignItems: 'center',
          }}
        >
          <View style={{ width: 2.5 * scale, height: '100%', backgroundColor: color }} />
        </View>
      </View>
    )
  }

  if (key === 'bell' || key === 'notifications') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Top pin */}
        <View style={{ width: 2 * scale, height: 2 * scale, backgroundColor: color, borderRadius: 1, marginBottom: -0.5 * scale }} />
        {/* Bell Dome */}
        <View
          style={{
            width: 15 * scale,
            height: 12 * scale,
            borderTopLeftRadius: 8 * scale,
            borderTopRightRadius: 8 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            borderBottomLeftRadius: 3 * scale,
            borderBottomRightRadius: 3 * scale,
          }}
        />
        {/* Clapper */}
        <View style={{ width: 4 * scale, height: 2 * scale, backgroundColor: color, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, marginTop: -0.5 * scale }} />
      </View>
    )
  }

  if (key === 'newspaper' || key === 'article' || key === 'feed') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 17 * scale,
            height: 18 * scale,
            borderRadius: 3 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            padding: 2.5 * scale,
            justifyContent: 'space-between',
          }}
        >
          {/* Header block */}
          <View style={{ width: '100%', height: 3.5 * scale, backgroundColor: color, borderRadius: 1 }} />
          {/* Text lines */}
          <View style={{ width: '100%', height: 1.5 * scale, backgroundColor: color, borderRadius: 1 }} />
          <View style={{ width: '70%', height: 1.5 * scale, backgroundColor: color, borderRadius: 1 }} />
        </View>
      </View>
    )
  }

  if (key === 'chat' || key === 'chatdots' || key === 'chatcircledots' || key === 'inbox') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 18 * scale,
            height: 14 * scale,
            borderRadius: 6 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            position: 'relative',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* 3 inner dots */}
          <View style={{ flexDirection: 'row', gap: 2 * scale }}>
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2 * scale, height: 2 * scale, borderRadius: 1, backgroundColor: color }} />
          </View>
          {/* Tail */}
          <View
            style={{
              position: 'absolute',
              bottom: -4 * scale,
              left: 3 * scale,
              width: 0,
              height: 0,
              borderLeftWidth: 3 * scale,
              borderRightWidth: 3 * scale,
              borderTopWidth: 4 * scale,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderTopColor: color,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'user' || key === 'usercircle' || key === 'account') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Head */}
        <View
          style={{
            width: 8 * scale,
            height: 8 * scale,
            borderRadius: 4 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            marginBottom: 1 * scale,
            backgroundColor: focused ? color : 'transparent',
          }}
        />
        {/* Torso */}
        <View
          style={{
            width: 16 * scale,
            height: 7 * scale,
            borderTopLeftRadius: 8 * scale,
            borderTopRightRadius: 8 * scale,
            borderWidth: 1.8 * scale,
            borderBottomWidth: 0,
            borderColor: color,
            backgroundColor: focused ? color : 'transparent',
          }}
        />
      </View>
    )
  }

  if (key === 'gear' || key === 'settings') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 16 * scale,
            height: 16 * scale,
            borderRadius: 8 * scale,
            borderWidth: 3 * scale,
            borderColor: color,
            borderStyle: 'dashed',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 5 * scale,
              height: 5 * scale,
              borderRadius: 2.5 * scale,
              borderWidth: 1.5 * scale,
              borderColor: color,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'trash' || key === 'delete') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Lid handle */}
        <View style={{ width: 6 * scale, height: 2 * scale, borderRadius: 1, borderWidth: 1 * scale, borderColor: color, marginBottom: -1 * scale }} />
        {/* Lid rim */}
        <View style={{ width: 16 * scale, height: 2 * scale, backgroundColor: color, borderRadius: 1 }} />
        {/* Can */}
        <View
          style={{
            width: 12 * scale,
            height: 13 * scale,
            borderWidth: 1.6 * scale,
            borderTopWidth: 0,
            borderColor: color,
            borderBottomLeftRadius: 3 * scale,
            borderBottomRightRadius: 3 * scale,
            flexDirection: 'row',
            justifyContent: 'space-evenly',
            paddingVertical: 1.5 * scale,
          }}
        >
          <View style={{ width: 1.2 * scale, height: '100%', backgroundColor: color }} />
          <View style={{ width: 1.2 * scale, height: '100%', backgroundColor: color }} />
        </View>
      </View>
    )
  }

  if (key === 'signout' || key === 'logout') {
    return (
      <View style={[styles.center, { width: s, height: s, flexDirection: 'row', alignItems: 'center' }]}>
        {/* Door Frame */}
        <View
          style={{
            width: 10 * scale,
            height: 16 * scale,
            borderWidth: 1.8 * scale,
            borderRightWidth: 0,
            borderColor: color,
            borderRadius: 2 * scale,
          }}
        />
        {/* Outgoing Arrow */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -2 * scale }}>
          <View style={{ width: 8 * scale, height: 2 * scale, backgroundColor: color }} />
          <View
            style={{
              width: 0,
              height: 0,
              borderTopWidth: 3.5 * scale,
              borderBottomWidth: 3.5 * scale,
              borderLeftWidth: 4 * scale,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderLeftColor: color,
              marginLeft: -1 * scale,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'mappin' || key === 'location') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 14 * scale,
            height: 14 * scale,
            borderRadius: 7 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 4 * scale, height: 4 * scale, borderRadius: 2 * scale, backgroundColor: color }} />
        </View>
        {/* Pin point */}
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: 3 * scale,
            borderRightWidth: 3 * scale,
            borderTopWidth: 5 * scale,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderTopColor: color,
            marginTop: -2 * scale,
          }}
        />
      </View>
    )
  }

  if (key === 'magnifyingglass' || key === 'search') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Circle Lens */}
        <View
          style={{
            width: 13 * scale,
            height: 13 * scale,
            borderRadius: 6.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
          }}
        />
        {/* Handle */}
        <View
          style={{
            width: 2 * scale,
            height: 7 * scale,
            backgroundColor: color,
            borderRadius: 1,
            transform: [{ rotate: '-45deg' }],
            marginTop: -3 * scale,
            marginLeft: 9 * scale,
          }}
        />
      </View>
    )
  }

  if (key === 'qrcode') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 17 * scale,
            height: 17 * scale,
            borderRadius: 3 * scale,
            borderWidth: 1.6 * scale,
            borderColor: color,
            padding: 2 * scale,
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignContent: 'space-between',
          }}
        >
          {/* 3 finder squares */}
          <View style={{ width: 4.5 * scale, height: 4.5 * scale, borderWidth: 1.5 * scale, borderColor: color }} />
          <View style={{ width: 4.5 * scale, height: 4.5 * scale, borderWidth: 1.5 * scale, borderColor: color }} />
          <View style={{ width: 4.5 * scale, height: 4.5 * scale, borderWidth: 1.5 * scale, borderColor: color }} />
          <View style={{ width: 3.5 * scale, height: 3.5 * scale, backgroundColor: color, borderRadius: 0.5 }} />
        </View>
      </View>
    )
  }

  if (key === 'clock') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 17 * scale,
            height: 17 * scale,
            borderRadius: 8.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Hands */}
          <View style={{ width: 1.6 * scale, height: 5 * scale, backgroundColor: color, marginTop: -2 * scale, borderRadius: 1 }} />
          <View style={{ width: 4 * scale, height: 1.6 * scale, backgroundColor: color, marginLeft: 2.5 * scale, marginTop: -1.6 * scale, borderRadius: 1 }} />
        </View>
      </View>
    )
  }

  if (key === 'lock') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Shackle */}
        <View
          style={{
            width: 9 * scale,
            height: 7 * scale,
            borderTopLeftRadius: 4.5 * scale,
            borderTopRightRadius: 4.5 * scale,
            borderWidth: 1.8 * scale,
            borderBottomWidth: 0,
            borderColor: color,
            marginBottom: -1 * scale,
          }}
        />
        {/* Lock Body */}
        <View
          style={{
            width: 15 * scale,
            height: 11 * scale,
            borderRadius: 2.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 2 * scale, height: 3 * scale, borderRadius: 1, backgroundColor: color }} />
        </View>
      </View>
    )
  }

  if (key === 'coffee') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {/* Cup Body */}
          <View
            style={{
              width: 13 * scale,
              height: 12 * scale,
              borderBottomLeftRadius: 6 * scale,
              borderBottomRightRadius: 6 * scale,
              borderWidth: 1.8 * scale,
              borderColor: color,
            }}
          />
          {/* Handle */}
          <View
            style={{
              width: 5 * scale,
              height: 7 * scale,
              borderTopRightRadius: 3.5 * scale,
              borderBottomRightRadius: 3.5 * scale,
              borderWidth: 1.6 * scale,
              borderLeftWidth: 0,
              borderColor: color,
              marginLeft: -0.5 * scale,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'shower') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Showerhead */}
        <View
          style={{
            width: 14 * scale,
            height: 7 * scale,
            borderTopLeftRadius: 7 * scale,
            borderTopRightRadius: 7 * scale,
            backgroundColor: color,
            marginBottom: 2 * scale,
          }}
        />
        {/* Water droplets */}
        <View style={{ flexDirection: 'row', gap: 3 * scale }}>
          <View style={{ width: 1.5 * scale, height: 4 * scale, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: 1.5 * scale, height: 5 * scale, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: 1.5 * scale, height: 4 * scale, borderRadius: 1, backgroundColor: color }} />
        </View>
      </View>
    )
  }

  if (key === 'dumbbell' || key === 'barbell' || key === 'wellness') {
    return (
      <View style={[styles.center, { width: s, height: s, flexDirection: 'row', alignItems: 'center' }]}>
        {/* Left Plate */}
        <View style={{ width: 3 * scale, height: 12 * scale, borderRadius: 1.5 * scale, backgroundColor: color }} />
        {/* Center Bar */}
        <View style={{ width: 10 * scale, height: 3 * scale, backgroundColor: color }} />
        {/* Right Plate */}
        <View style={{ width: 3 * scale, height: 12 * scale, borderRadius: 1.5 * scale, backgroundColor: color }} />
      </View>
    )
  }

  if (key === 'stuvin') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        {/* Quad-petal STUVIN Brand Symbol */}
        <View style={{ width: 16 * scale, height: 16 * scale, position: 'relative' }}>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: 7 * scale,
              height: 7 * scale,
              borderTopLeftRadius: 7 * scale,
              backgroundColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              width: 7 * scale,
              height: 7 * scale,
              borderTopRightRadius: 7 * scale,
              backgroundColor: '#312e81',
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              width: 7 * scale,
              height: 7 * scale,
              borderBottomLeftRadius: 7 * scale,
              backgroundColor: '#06b6d4',
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              right: 0,
              width: 7 * scale,
              height: 7 * scale,
              borderBottomRightRadius: 7 * scale,
              backgroundColor: color,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'check' || key === 'checkcircle') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 17 * scale,
            height: 17 * scale,
            borderRadius: 8.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 7 * scale,
              height: 4 * scale,
              borderLeftWidth: 1.8 * scale,
              borderBottomWidth: 1.8 * scale,
              borderColor: color,
              transform: [{ rotate: '-45deg' }],
              marginTop: -1.5 * scale,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'chevronright' || key === 'caretright') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 7 * scale,
            height: 7 * scale,
            borderTopWidth: 2 * scale,
            borderRightWidth: 2 * scale,
            borderColor: color,
            transform: [{ rotate: '45deg' }],
            marginLeft: -2 * scale,
          }}
        />
      </View>
    )
  }

  if (key === 'chevronleft' || key === 'caretleft') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 7 * scale,
            height: 7 * scale,
            borderBottomWidth: 2 * scale,
            borderLeftWidth: 2 * scale,
            borderColor: color,
            transform: [{ rotate: '45deg' }],
            marginLeft: 2 * scale,
          }}
        />
      </View>
    )
  }

  if (key === 'eye') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 18 * scale,
            height: 11 * scale,
            borderRadius: 8 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 5 * scale,
              height: 5 * scale,
              borderRadius: 2.5 * scale,
              backgroundColor: color,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'eyeslash' || key === 'eyeclosed') {
    return (
      <View style={[styles.center, { width: s, height: s, position: 'relative' }]}>
        <View
          style={{
            width: 18 * scale,
            height: 11 * scale,
            borderRadius: 8 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 4 * scale,
              height: 4 * scale,
              borderRadius: 2 * scale,
              backgroundColor: color,
            }}
          />
        </View>
        <View
          style={{
            position: 'absolute',
            width: 20 * scale,
            height: 1.8 * scale,
            backgroundColor: color,
            transform: [{ rotate: '-45deg' }],
          }}
        />
      </View>
    )
  }

  if (key === 'heart') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View style={{ width: 14 * scale, height: 13 * scale, position: 'relative' }}>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0.5 * scale,
              width: 7 * scale,
              height: 7 * scale,
              borderRadius: 3.5 * scale,
              backgroundColor: focused ? color : 'transparent',
              borderWidth: 1.6 * scale,
              borderColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: 0,
              right: 0.5 * scale,
              width: 7 * scale,
              height: 7 * scale,
              borderRadius: 3.5 * scale,
              backgroundColor: focused ? color : 'transparent',
              borderWidth: 1.6 * scale,
              borderColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 1 * scale,
              left: 2.2 * scale,
              width: 9.6 * scale,
              height: 9.6 * scale,
              backgroundColor: focused ? color : 'transparent',
              borderBottomWidth: 1.6 * scale,
              borderRightWidth: 1.6 * scale,
              borderColor: color,
              transform: [{ rotate: '45deg' }],
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'star') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 14 * scale,
            height: 14 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            borderRadius: 3 * scale,
            transform: [{ rotate: '45deg' }],
            backgroundColor: focused ? color : 'transparent',
          }}
        />
      </View>
    )
  }

  if (key === 'bookmark') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 13 * scale,
            height: 16 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            borderRadius: 2 * scale,
            backgroundColor: focused ? color : 'transparent',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              position: 'absolute',
              bottom: -4 * scale,
              left: 2.5 * scale,
              width: 0,
              height: 0,
              borderLeftWidth: 4 * scale,
              borderRightWidth: 4 * scale,
              borderBottomWidth: 4 * scale,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: '#ffffff',
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'tag') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 14 * scale,
            height: 10 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            borderRadius: 2 * scale,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 3 * scale, height: 3 * scale, borderRadius: 1.5 * scale, backgroundColor: color }} />
        </View>
      </View>
    )
  }

  if (key === 'arrowsclockwise' || key === 'refresh') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 16 * scale,
            height: 16 * scale,
            borderRadius: 8 * scale,
            borderWidth: 1.8 * scale,
            borderTopColor: 'transparent',
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'flex-start',
          }}
        >
          <View
            style={{
              width: 0,
              height: 0,
              borderTopWidth: 3 * scale,
              borderBottomWidth: 3 * scale,
              borderRightWidth: 4 * scale,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderRightColor: color,
              marginTop: -3.5 * scale,
              marginLeft: -7 * scale,
            }}
          />
        </View>
      </View>
    )
  }

  if (key === 'warningcircle' || key === 'warning' || key === 'alert') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 17 * scale,
            height: 17 * scale,
            borderRadius: 8.5 * scale,
            borderWidth: 1.8 * scale,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5 * scale,
          }}
        >
          <View style={{ width: 1.8 * scale, height: 6 * scale, backgroundColor: color, borderRadius: 1 }} />
          <View style={{ width: 1.8 * scale, height: 1.8 * scale, backgroundColor: color, borderRadius: 1 }} />
        </View>
      </View>
    )
  }

  if (key === 'x' || key === 'close') {
    return (
      <View style={[styles.center, { width: s, height: s, position: 'relative' }]}>
        <View style={{ position: 'absolute', width: 14 * scale, height: 2 * scale, backgroundColor: color, borderRadius: 1, transform: [{ rotate: '45deg' }] }} />
        <View style={{ position: 'absolute', width: 14 * scale, height: 2 * scale, backgroundColor: color, borderRadius: 1, transform: [{ rotate: '-45deg' }] }} />
      </View>
    )
  }

  if (key === 'plus' || key === 'add') {
    return (
      <View style={[styles.center, { width: s, height: s, position: 'relative' }]}>
        <View style={{ position: 'absolute', width: 14 * scale, height: 2 * scale, backgroundColor: color, borderRadius: 1 }} />
        <View style={{ position: 'absolute', width: 2 * scale, height: 14 * scale, backgroundColor: color, borderRadius: 1 }} />
      </View>
    )
  }

  if (key === 'sharenetwork' || key === 'share') {
    return (
      <View style={[styles.center, { width: s, height: s, position: 'relative' }]}>
        <View style={{ position: 'absolute', right: 2 * scale, top: 2 * scale, width: 4 * scale, height: 4 * scale, borderRadius: 2 * scale, backgroundColor: color }} />
        <View style={{ position: 'absolute', left: 2 * scale, top: 8 * scale, width: 4 * scale, height: 4 * scale, borderRadius: 2 * scale, backgroundColor: color }} />
        <View style={{ position: 'absolute', right: 2 * scale, bottom: 2 * scale, width: 4 * scale, height: 4 * scale, borderRadius: 2 * scale, backgroundColor: color }} />
        <View style={{ position: 'absolute', width: 10 * scale, height: 1.5 * scale, backgroundColor: color, transform: [{ rotate: '-30deg' }], left: 4 * scale, top: 5 * scale }} />
        <View style={{ position: 'absolute', width: 10 * scale, height: 1.5 * scale, backgroundColor: color, transform: [{ rotate: '30deg' }], left: 4 * scale, bottom: 5 * scale }} />
      </View>
    )
  }

  if (key === 'play' || key === 'playcircle') {
    return (
      <View style={[styles.center, { width: s, height: s }]}>
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: 10 * scale,
            borderTopWidth: 6 * scale,
            borderBottomWidth: 6 * scale,
            borderLeftColor: color,
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            marginLeft: 2 * scale,
          }}
        />
      </View>
    )
  }

  return null
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
