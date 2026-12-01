import 'zone.js';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { loadRuntimeAppConfig } from './app/core/services/app-config.service';

loadRuntimeAppConfig().then(() => {
  bootstrapApplication(App, appConfig)
    .catch((err) => console.error(err));
});
