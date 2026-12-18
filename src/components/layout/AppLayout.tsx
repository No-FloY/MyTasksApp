import { ArrowUpRight, Ellipsis, Leaf, ShieldCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { navigation, type PageId } from '@/app/navigation'
import { cn } from '@/lib/utils'
import { PwaStatus } from '@/components/pwa/PwaStatus'

interface AppLayoutProps {
  currentPage: PageId
  children: ReactNode
}

export function AppLayout({ currentPage, children }: AppLayoutProps) {
  const [more, setMore] = useState(false)
  const extra = navigation.filter((page) => 'extra' in page)
  const hasActiveExtra = extra.some(({ id }) => id === currentPage)
  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
      >Перейти к содержимому</a>
      <aside className="sidebar" aria-label="Основная панель">
        <a className="brand" href="#today" aria-label="Задачник — на страницу Сегодня">
          <span className="brand-mark"><Leaf size={24} strokeWidth={1.65} aria-hidden="true" /></span>
          <span>Задачник<span className="brand-caption">В своём ритме</span></span>
        </a>

        <div className="nav-caption">ЛИЧНОЕ ПРОСТРАНСТВО</div>
        <nav className="main-navigation" aria-label="Разделы приложения">
          {navigation.filter((page) => !('extra' in page)).map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              onClick={() => setMore(false)}
              className={cn('navigation-link', currentPage === id && 'is-active')}
              aria-current={currentPage === id ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
              <span>{label}</span>
              {currentPage === id && <span className="navigation-dot" aria-hidden="true" />}
            </a>
          ))}
          <button type="button" className={cn('nav-more', hasActiveExtra && 'is-active')}
            aria-expanded={more} aria-controls="extra-sections" onClick={() => setMore(!more)}>
            <Ellipsis size={19} aria-hidden="true" />Ещё
          </button>
          <div className={cn('nav-extra', more && 'is-open')} id="extra-sections">
            {extra.map(({ id, label, icon: Icon }) => (
              <a key={id} href={`#${id}`} className={cn('nav-extra-link', currentPage === id && 'is-active')}
                aria-current={currentPage === id ? 'page' : undefined} onClick={() => setMore(false)}>
                <Icon size={19} strokeWidth={1.7} aria-hidden="true" />{label}
              </a>
            ))}
          </div>
        </nav>

        <div className="sidebar-note">
          <span className="sidebar-note-icon"><Leaf size={20} aria-hidden="true" /></span>
          <p>Большое начинается<br />с маленьких шагов.</p>
          <span>Один день за раз.</span>
          <ArrowUpRight className="sidebar-note-arrow" size={20} aria-hidden="true" />
        </div>

        <div className="local-storage-note">
          <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />
          <span>Данные в вашем браузере</span>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <span>Моё пространство <span className="breadcrumb-slash">/</span> <strong>{navigation.find((page) => page.id === currentPage)?.label}</strong></span>
          <span className="local-badge"><span aria-hidden="true" />Локальное хранение</span>
        </header>
        <PwaStatus />
        <main id="main-content" className="main-content" tabIndex={-1}>{children}</main>
        <footer className="page-footer"><Leaf size={14} aria-hidden="true" />Меньше спешки. Больше внимания к себе.</footer>
      </div>
    </div>
  )
}
