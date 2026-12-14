import { useCallback, useEffect, useState } from 'react'
import { toast } from './api'

/**
 * 拉取接口数据：返回 [data, reload]。
 * 401 静默（登录态会被 api 层清掉，App 自动切回登录页），其余错误弹 toast。
 *
 * deps 用于「依赖变化时重新拉取」，比如状态筛选器。
 */
export function useApi(fetcher, deps = []) {
  const [data, setData] = useState(null)
  const reload = useCallback(async () => {
    try {
      setData(await fetcher())
    } catch (e) {
      if (e.status !== 401) toast(e.message, 'error')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
  return [data, reload]
}
