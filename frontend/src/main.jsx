import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { initPointer } from './glass/usePointer.js'
import './styles/base.css'
import './styles/glass.css'

// 玻璃按钮的弹性浮动依赖全局光标位置：整个应用只挂一个监听
initPointer()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
