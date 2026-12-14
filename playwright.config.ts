import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir:'e2e',
  timeout:process.env.PW_SOFTWARE_GL==='1'?80000:45000,
  workers:1,
  retries:0,
  reporter:'list',
  use:{
    browserName:'chromium',baseURL:'http://127.0.0.1:4181',
    launchOptions:{
      executablePath:process.env.PW_CHROMIUM_EXECUTABLE,
      args:process.env.PW_SOFTWARE_GL==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader','--in-process-gpu','--disable-dev-shm-usage']:[]
    },
    screenshot:'only-on-failure',
    trace:'retain-on-failure',
  },
  webServer:{command:'npm run build && npm run preview -- --port 4181 --strictPort',url:'http://127.0.0.1:4181',timeout:120000},
})
