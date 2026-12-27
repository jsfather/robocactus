import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, PanelCard, StatusBadge } from '@/components/ui/FormControls'
import { PanelPage } from '@/components/layout/PanelShell'
import { useAuth } from '@/hooks/useAuth'
import { fetchActiveLeagues, fetchCompanyTeams, fetchMyCompanies } from '@/features/companies/api'
import { TeamRegistrationWizard } from '@/features/registration/TeamRegistrationWizard'
import { RegistrationGuidance } from '@/components/panel/RegistrationGuidance'
import { computeLeaguePeriod, periodBadgeClass } from '@/features/leagues/period'
import type { Company, League, Team } from '@/types/database'
import { backend } from '@/lib/backend'

async function withConfirmedClearance(rows:Team[]){
  if(!rows.length)return rows
  const result=await backend.from('team_attendance_clearances').select('team_id').in('team_id',rows.map(team=>team.id)).eq('stage','confirmed')
  if(result.error)return rows
  const cleared=new Set<string>((result.data??[]).map((row:{team_id:string})=>row.team_id))
  return rows.map(team=>cleared.has(team.id)?{...team,status:'approved' as const,lifecycle_status:'completed' as const,registration_stage:'completed' as const,registration_progress:100}:team)
}

export function CompanyCompetitionsPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { user, loading: authLoading } = useAuth()
  const [companies, setCompanies] = useState<Company[]>([])
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null)
  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [registerLeagueId, setRegisterLeagueId] = useState<string | null>(null)
  const [resumeTeamId, setResumeTeamId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? null

  const reload = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      const myCompanies = await fetchMyCompanies(user.id)
      setCompanies(myCompanies)
      const cid =
        activeCompanyId && myCompanies.some((c) => c.id === activeCompanyId)
          ? activeCompanyId
          : myCompanies[0]?.id ?? null
      setActiveCompanyId(cid)
      const [allLeagues, companyTeams] = await Promise.all([
        fetchActiveLeagues(),
        cid ? fetchCompanyTeams(cid) : Promise.resolve([] as Team[]),
      ])
      setLeagues(allLeagues)
      setTeams(await withConfirmedClearance(companyTeams))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [user, activeCompanyId, t])

  useEffect(() => {
    if (authLoading || !user) return
    void reload()
  }, [user, authLoading, reload])

  if (authLoading || loading) {
    return <div className="px-4 py-12 text-center text-rc-muted">{t('app.loading')}</div>
  }

  if (!companies.length) {
    return (
      <PanelPage title={t('competitions.title')} description={t('competitions.needCompany')} index="CMP">
        <RegistrationGuidance kind="leagues" />
        <Link to="/company" className="text-sm text-rc-blue hover:underline">
          {t('company.panelTitle')} →
        </Link>
      </PanelPage>
    )
  }

  return (
    <PanelPage
      title={t('competitions.title')}
      description={t('competitions.subtitle')}
      index="CMP"
      actions={
        companies.length > 1 && !registerLeagueId ? (
          <select
            className="border border-rc-line bg-rc-navy px-3 py-2 text-sm"
            value={activeCompanyId ?? ''}
            onChange={(e) => setActiveCompanyId(e.target.value)}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : undefined
      }
    >
      {!registerLeagueId ? <RegistrationGuidance kind="leagues" /> : null}
      {error ? <p className="text-sm text-red-400">{error}</p> : null}

      {registerLeagueId && activeCompanyId ? (
        <TeamRegistrationWizard
          key={resumeTeamId ?? registerLeagueId}
          companyId={activeCompanyId}
          initialLeagueId={registerLeagueId}
          initialTeamId={resumeTeamId ?? undefined}
          onCancel={() => {
            setRegisterLeagueId(null)
            setResumeTeamId(null)
            if (activeCompanyId) void fetchCompanyTeams(activeCompanyId).then(withConfirmedClearance).then(setTeams).catch((err: Error) => setError(err.message))
          }}
          onCompleted={(team) => {
            setTeams((prev) => [team, ...prev.filter((x) => x.id !== team.id)])
            setRegisterLeagueId(null)
            setResumeTeamId(null)
            void navigate(`/team/${team.id}/attendance`)
          }}
        />
      ) : (
        <div className="space-y-3">
          <PanelCard title={t('competitions.myLeagues')} description={activeCompany?.name}>
            {leagues.length === 0 ? (
              <p className="text-sm text-rc-muted">{t('competitions.noLeagues')}</p>
            ) : (
              <ul className="divide-y divide-rc-line/70">
                {leagues.map((league) => {
                  const leagueTeams = teams.filter((team) =>
                    team.league_id === league.id && !team.archived_at &&
                    (team.season_year ?? league.current_season_year) === league.current_season_year &&
                    (team.season_month ?? league.current_season_month) === league.current_season_month,
                  )
                  const period = computeLeaguePeriod(league)
                  const registrationOpen = period === 'open' && (league.registration_cycle_status ?? 'open') === 'open'
                  return (
                    <li key={league.id} className="space-y-3 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-medium">{league.name}</h3>
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] ${periodBadgeClass(period)}`}
                          >
                            {t(`leaguePage.period.${period}`)}
                          </span>
                        </div>
                        {registrationOpen ? (
                          <Button type="button" onClick={() => { setResumeTeamId(null); setRegisterLeagueId(league.id) }}>
                            {t('competitions.registerTeam')}
                          </Button>
                        ) : <span className="rounded-xl border border-rc-line px-3 py-2 text-xs text-rc-muted">ثبت‌نام این دوره بسته است</span>}
                      </div>
                      {leagueTeams.length ? (
                        <ul className="space-y-2">
                          {leagueTeams.map((team) => (
                            <li key={team.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rc-line px-3 py-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="break-all text-sm font-bold">{team.name}</span>
                                <StatusBadge
                                  status={team.lifecycle_status === 'awaiting_payment' ? 'under_review' : team.status}
                                  label={team.lifecycle_status === 'awaiting_payment' ? 'در انتظار پرداخت' : t(`team.statuses.${team.status}`, {
                                    defaultValue: team.status,
                                  })}
                                />
                              </div>
                              {team.lifecycle_status === 'awaiting_payment' || ['invoice', 'payment'].includes(team.registration_stage ?? '') ? (
                                <Link to={`/payments/teams/${team.id}`} className="rounded-xl bg-rc-accent px-4 py-2 text-sm font-bold text-white">پرداخت و ویرایش</Link>
                              ) : ['technical', 'technical_review', 'rules'].includes(team.registration_stage ?? '') ? (
                                <Link to={`/team/${team.id}/attendance`} className="rounded-xl bg-sky-700 px-4 py-2 text-sm font-bold text-white">ادامه ثبت‌نام</Link>
                              ) : !['completed', 'cancelled'].includes(team.lifecycle_status ?? '') || team.status === 'draft' ? (
                                <Button type="button" onClick={() => { setResumeTeamId(team.id); setRegisterLeagueId(league.id) }}>تکمیل ثبت‌نام</Button>
                              ) : (
                                <Link to={`/team/${team.id}`} className="rounded-xl border border-rc-line px-4 py-2 text-sm font-bold hover:bg-rc-hover">{t('team.view')}</Link>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : <p className="text-xs text-rc-muted">{t('competitions.noTeamYet')}</p>}
                    </li>
                  )
                })}
              </ul>
            )}
          </PanelCard>
        </div>
      )}
    </PanelPage>
  )
}
