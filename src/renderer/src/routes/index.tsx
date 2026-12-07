import { Navigate } from 'react-router-dom'
import Home from '@renderer/pages/home'
import Telegram from '@renderer/pages/telegram'
import Zapret from '@renderer/pages/zapret'
import Warp from '@renderer/pages/warp'
import Settings from '@renderer/pages/settings'
import About from '@renderer/pages/about'
import Account from '@renderer/pages/account'

const routes = [
  { path: '/', element: <Navigate to="/home" replace /> },
  { path: '/home', element: <Home /> },
  { path: '/telegram', element: <Telegram /> },
  { path: '/zapret', element: <Zapret /> },
  { path: '/warp', element: <Warp /> },
  { path: '/account', element: <Account /> },
  { path: '/settings', element: <Settings /> },
  { path: '/about', element: <About /> }
]

export default routes
