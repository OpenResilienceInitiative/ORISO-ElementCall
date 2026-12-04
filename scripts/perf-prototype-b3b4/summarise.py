# PROTOTYPE: median summary of b3/b4 result files for one label
import json, sys, statistics as st, glob, os
label = sys.argv[1]
R = os.environ.get('PERF_OUT', 'perf-results')
med = lambda xs: (round(st.median(xs)) if xs else None)
for f in sorted(glob.glob(f'{R}/b3-{label}-*.json')):
    d = json.load(open(f)); print('==', os.path.basename(f))
    for k in ['cold', 'warm', 'warm2']:
        rs = [r[k] for r in d]
        t = lambda key: med([r['trace'].get(key, 0) for r in rs])
        print(f"  {k:5} netKB={med([r['networkBytes']/1024 for r in rs])} req={med([r['appRequests'] for r in rs])} cached={med([r['servedFromCache'] for r in rs])} 304={med([r['status304'] for r in rs])} parse={t('parseMs')} compile={t('compileMs')} eval={t('evaluateMs')} consumeCache={t('consumeCacheMs')} longTasks={t('longTasks')} longTaskMs={t('longTaskMs')} load={med([r['frame'].get('load',-1) for r in rs])}")
for f in sorted(glob.glob(f'{R}/b4-{label}-*.json')):
    d = json.load(open(f)); print('==', os.path.basename(f), 'runs', len(d))
    for k in ['firstJoin', 'secondJoin']:
        rs = [r[k] for r in d]
        m = lambda key: med([r['marks'][key] for r in rs if key in r['marks']])
        print(f"  {k:10} ownVideoVisible={m('ownVideoVisible')} ownAudioSent={m('ownAudioSent')} ownVideoSent={m('ownVideoSent')} firstRemoteAudio={m('firstRemoteAudio')} firstRemoteFrame={m('firstRemoteFrame')} remoteVisible={m('remoteVideoVisible')} | jwt={med([r['jwtRequests'] for r in rs])} openid={med([r['openidRequests'] for r in rs])} synapse(ex sync)={med([r['synapseRequestsExSync'] for r in rs])} statePUT={med([r['counts'].get('matrix:state-put',0) for r in rs])} wellknown={med([r['counts'].get('matrix:well-known',0) for r in rs])} longTasks={med([r['longTasks'] for r in rs])} ltMs={med([r['longTaskMs'] for r in rs])}")
    print(f"  bytes call open: coldKB={med([r['coldBytes']['networkKB'] for r in d])} warmKB={med([r['warmBytes']['networkKB'] for r in d])} warmFromCache={med([r['warmBytes']['fromCache'] for r in d])}/{med([r['warmBytes']['appRequests'] for r in d])}")
