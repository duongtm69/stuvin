import React, { useState } from 'react'
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from '../components/SafeAreaView'
import { AppHeader } from '../components/AppHeader'
import { getApiClient } from '../services/api'

export interface CustomerQrRecord {
  id: string
  status: string
  [key: string]: unknown
}

interface CustomerQrScannerScreenProps {
  onBack: () => void
  onSuccess?: (record: CustomerQrRecord) => void
}

export const CustomerQrScannerScreen: React.FC<CustomerQrScannerScreenProps> = ({
  onBack,
  onSuccess,
}) => {
  const [manualToken, setManualToken] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successRecord, setSuccessRecord] = useState<CustomerQrRecord | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    () => `checkin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  )

  const handleCheckIn = async (tokenToUse?: string) => {
    const token = tokenToUse ?? manualToken
    if (!token.trim()) {
      setError('Vui lòng quét hoặc nhập mã QR buổi học')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const api = getApiClient()
      const res = await api.attendance.selfCheckIn(token.trim(), idempotencyKey)

      if (res.success) {
        const rec = res.record as unknown as CustomerQrRecord
        setSuccessRecord(rec)
        if (onSuccess) {
          onSuccess(rec)
        }
      } else {
        setError('Điểm danh không thành công')
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi kết nối khi điểm danh. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  const handleRetry = () => {
    // Retries use the SAME logical idempotency key
    handleCheckIn()
  }

  const handleResetForNewScan = () => {
    // New action generates a FRESH idempotency key
    setIdempotencyKey(`checkin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    setManualToken('')
    setSuccessRecord(null)
    setError(null)
  }

  return (
    <SafeAreaView style={styles.container}>
      <AppHeader title="Quét mã điểm danh" showBack onBack={onBack} />

      <View style={styles.content}>
        {successRecord ? (
          <View style={styles.successCard}>
            <Text style={styles.successBadge}>✓ ĐIỂM DANH THÀNH CÔNG</Text>
            <Text style={styles.successTitle}>
              Trạng thái: {successRecord.status === 'LATE' ? 'Đến muộn' : 'Có mặt'}
            </Text>
            <Text style={styles.successSub}>
              Bản ghi đã được xác nhận bởi hệ thống phòng học.
            </Text>

            <TouchableOpacity style={styles.actionBtn} onPress={handleResetForNewScan}>
              <Text style={styles.actionBtnText}>Quét mã khác</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.scannerCard}>
            <View style={styles.viewfinder}>
              <Text style={styles.viewfinderText}>[ Camera Viewfinder ]</Text>
              <Text style={styles.viewfinderSub}>Hướng camera về phía mã QR trên màn hình studio</Text>
            </View>

            <View style={styles.manualSection}>
              <Text style={styles.manualLabel}>Hoặc nhập mã QR (Dev / Backup):</Text>
              <TextInput
                style={styles.input}
                placeholder="Dán chuỗi token QR tại đây"
                placeholderTextColor="#94a3b8"
                value={manualToken}
                onChangeText={setManualToken}
                autoCapitalize="none"
              />

              {error && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                  <TouchableOpacity style={styles.retryBtn} onPress={handleRetry}>
                    <Text style={styles.retryBtnText}>Thử lại</Text>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                style={[styles.submitBtn, loading && styles.btnDisabled]}
                onPress={() => handleCheckIn()}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.submitBtnText}>Xác nhận điểm danh</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  scannerCard: {
    flex: 1,
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    justifyContent: 'space-between',
  },
  viewfinder: {
    flex: 1,
    backgroundColor: '#090d16',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#38bdf8',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    marginBottom: 16,
  },
  viewfinderText: {
    color: '#38bdf8',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  viewfinderSub: {
    color: '#94a3b8',
    fontSize: 13,
    textAlign: 'center',
  },
  manualSection: {
    paddingTop: 8,
  },
  manualLabel: {
    color: '#cbd5e1',
    fontSize: 13,
    marginBottom: 8,
    fontWeight: '500',
  },
  input: {
    backgroundColor: '#0f172a',
    borderRadius: 8,
    padding: 12,
    color: '#f8fafc',
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 12,
  },
  submitBtn: {
    backgroundColor: '#2563eb',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  errorBox: {
    backgroundColor: '#451a1a',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
    marginBottom: 8,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#b91c1c',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  successCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginTop: 40,
  },
  successBadge: {
    color: '#4ade80',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 12,
  },
  successTitle: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  successSub: {
    color: '#94a3b8',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
  },
  actionBtn: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
  },
  actionBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
})
