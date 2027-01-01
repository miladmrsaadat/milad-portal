package ir.milad.portal.companion;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** A private shortcut. No project, message or authorization data on the home screen. */
public final class SaraWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Intent open = new Intent(context, Sara.class).setAction(Intent.ACTION_MAIN);
        PendingIntent action = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.sara_widget);
        view.setOnClickPendingIntent(R.id.open_sara, action);
        manager.updateAppWidget(ids, view);
    }
}
