/**
 * Reusable Segmented Control & Sub-tabs Switcher for STUVIN Mobile
 */

import { View, Text, Pressable, StyleSheet, useColorScheme } from 'react-native'

export interface SegmentOption<T extends string> {
  id: T
  label: string
  badge?: string | number | undefined
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[]
  selectedId: T
  onSelect: (id: T) => void
}

export function SegmentedControl<T extends string>({
  options,
  selectedId,
  onSelect,
}: SegmentedControlProps<T>) {
  const isDarkMode = useColorScheme() === 'dark'

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: isDarkMode ? '#1e293b' : '#f1f5f9',
          borderColor: isDarkMode ? '#334155' : '#e2e8f0',
        },
      ]}
    >
      {options.map((opt) => {
        const isSelected = selectedId === opt.id
        return (
          <Pressable
            key={opt.id}
            onPress={() => onSelect(opt.id)}
            style={({ pressed }) => [
              styles.segmentBtn,
              isSelected && [
                styles.segmentBtnActive,
                { backgroundColor: isDarkMode ? '#0f172a' : '#ffffff' },
              ],
              { opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                {
                  color: isSelected
                    ? isDarkMode
                      ? '#818cf8'
                      : '#4f46e5'
                    : isDarkMode
                    ? '#94a3b8'
                    : '#64748b',
                  fontWeight: isSelected ? '700' : '500',
                },
              ]}
            >
              {opt.label}
            </Text>

            {opt.badge !== undefined && (
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: isSelected
                      ? isDarkMode
                        ? '#3730a3'
                        : '#ede9fe'
                      : isDarkMode
                      ? '#334155'
                      : '#e2e8f0',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    {
                      color: isSelected
                        ? isDarkMode
                          ? '#e0e7ff'
                          : '#4f46e5'
                        : isDarkMode
                        ? '#94a3b8'
                        : '#64748b',
                    },
                  ]}
                >
                  {opt.badge}
                </Text>
              </View>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    marginHorizontal: 16,
    marginVertical: 10,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
    gap: 6,
  },
  segmentBtnActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentText: {
    fontSize: 13,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
})
