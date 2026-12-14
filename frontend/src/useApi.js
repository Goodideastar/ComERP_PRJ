import { useCallback, useEffect, useState } from 'react'
import { toast, isMissingEndpoint } from './api'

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

/**
 * 不弹 toast 的取数 hook，用于「后端可能还没实现」的新接口。
 *
 * 返回 { data, loading, missing, error, reload }：
 *  - missing=true  接口 404/501/网络不可达（页面显示空态 + 说明，不要 toast）
 *  - error         其它错误对象，页面自行决定行内提示
 * 401 仍然静默，登录态由 api 层清除后 App 自动回登录页。
 */
export function useApiSafe(fetcher, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, missing: false, error: null })
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }))
    try {
      const data = await fetcher()
      setState({ data, loading: false, missing: false, error: null })
      return data
    } catch (e) {
      if (e.status !== 401) {
        setState({ data: null, loading: false, missing: isMissingEndpoint(e), error: e })
      }
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
  return { ...state, reload }
}
