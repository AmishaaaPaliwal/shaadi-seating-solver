import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import FindTable from './FindTable.tsx'

// Guests arrive from the QR code at ?find=<plan id>; everyone else gets the planner.
const findId = new URLSearchParams(location.search).get('find')

createRoot(document.getElementById('root')!).render(
  <StrictMode>{findId ? <FindTable id={findId} /> : <App />}</StrictMode>,
)
