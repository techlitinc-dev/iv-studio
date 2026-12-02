const environment = typeof PROCESS_ENV === 'undefined' ? {} : PROCESS_ENV
window.CLOUDFLARE_COMMIT_SHA = environment.WORKERS_CI_COMMIT_SHA || 'local'
window.CLOUDFLARE_BRANCH = environment.WORKERS_CI_BRANCH || 'local'
