import { useState } from 'react'
import { api } from '../api'
import { useApi } from '../useApi'
import Tabs from '../components/Tabs.jsx'
import PickTab from './warehouse/PickTab.jsx'
import ApprovalTab from './warehouse/ApprovalTab.jsx'
import ProductStockTab from './warehouse/ProductStockTab.jsx'
import MaterialQueryTab from './warehouse/MaterialQueryTab.jsx'
import Products from './warehouse/Products.jsx'

export default function Warehouse() {
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'pick')
  // 待审核数量显示在页签角标上，子页签操作后刷新
  const [pending, refreshPending] = useApi(
    () => api.get('/warehouse/approvals?status=' + encodeURIComponent('待审核')),
  )
  const count = pending?.length || 0

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>仓库</h2>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'pick', name: '生产领料' },
          { key: 'approve', name: '进出审核', count },
          { key: 'product', name: '成品 / 半成品入库' },
          { key: 'materials', name: '查询物料' },
          { key: 'bom', name: '制作 BOM' },
        ]}
      />

      {tab === 'pick' && <PickTab onChanged={refreshPending} />}
      {tab === 'approve' && <ApprovalTab onChanged={refreshPending} />}
      {tab === 'product' && <ProductStockTab onChanged={refreshPending} />}
      {tab === 'materials' && <MaterialQueryTab />}
      {tab === 'bom' && <Products />}
    </div>
  )
}
