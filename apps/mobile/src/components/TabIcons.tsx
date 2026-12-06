import { View, StyleSheet } from 'react-native'
import { StuvinIcon } from './StuvinIcon'

interface TabIconProps {
  name: 'home' | 'feed' | 'inbox' | 'account'
  focused: boolean
  color: string
  showBadge?: boolean
}

export function TabIcon({ name, focused, color, showBadge }: TabIconProps) {
  const iconMap: Record<TabIconProps['name'], string> = {
    home: 'House',
    feed: 'Newspaper',
    inbox: 'ChatCircleDots',
    account: 'User',
  }

  return (
    <View style={styles.iconContainer}>
      <StuvinIcon
        name={iconMap[name]}
        size={24}
        color={color}
        focused={focused}
      />
      {showBadge && <View style={styles.badgeDot} />}
    </View>
  )
}

const styles = StyleSheet.create({
  iconContainer: {
    width: 28,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badgeDot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#ef4444',
  },
})
