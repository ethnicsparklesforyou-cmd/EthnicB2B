package com.ethnicsparkles.business

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannels()
    loadReactNative(this)
  }

  /**
   * Push notification channels (Android 8+). Ids must match the backend (pushService.channelFor).
   * High importance = heads-up banner + sound, like food-delivery apps. Users can mute each one
   * separately in system settings, e.g. silence offers but keep order updates.
   */
  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    val channels = listOf(
      Triple("orders", "Order updates", "Order confirmation, shipping and delivery updates"),
      Triple("offers", "Offers & new arrivals", "Sales, new collections and back-in-stock alerts"),
      Triple("general", "General", "Announcements and other updates"),
    ).map { (id, name, description) ->
      NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
        this.description = description
        enableVibration(true)
      }
    }
    manager.createNotificationChannels(channels)
  }
}
